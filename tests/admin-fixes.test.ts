/**
 * The admin fixes of 2026-12-17: donor totals that stopped in May, the
 * orders card that asked Kevin to pack Printful orders, a review queue
 * that could not be cleared, and the campus login reaching Kevin-only
 * pages and sends.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import { donorTotals } from '../src/lib/admin/donor-totals';
import { countOrders, orderCardCopy } from '../src/lib/admin/order-counts';
import { kidNeedsReview } from '../src/lib/admin/needs-review';
import { formatDay } from '../src/lib/admin/format-day';
import { campusMayOpen } from '../src/lib/admin-access';
import { readSessionRoleEdge } from '../src/lib/admin-session-edge';

const gift = (date: string, amount: string, status = 'Succeeded') => ({ date, amount, status });

test('donor totals: gifts after the stored date are added, earlier ones are already in it', () => {
  const t = donorTotals(
    { total: '1863.16', firstGift: '2023-08-03', lastGift: '2026-05-09' },
    [gift('2026-04-22', '25.00'), gift('2026-05-09', '25.00'), gift('2026-07-01', '300.00'), gift('2026-12-12', '400.10')]
  );
  assert.deepEqual(t, { lifetimeGiving: 2563.26, firstGift: '2023-08-03', lastGift: '2026-12-12' });
});

test('donor totals: no stored date means the full sum of the gifts', () => {
  const t = donorTotals({ total: '0.00', firstGift: null, lastGift: null }, [
    gift('2026-12-10', '30.00'),
    gift('2026-08-18', '55.00'),
  ]);
  assert.deepEqual(t, { lifetimeGiving: 85, firstGift: '2026-08-18', lastGift: '2026-12-10' });
});

test('donor totals: refunds and dateless rows are left out, and no gifts keeps what was stored', () => {
  const stored = { total: '76.48', firstGift: '2023-11-14', lastGift: '2024-12-18' };
  const same = { lifetimeGiving: 76.48, firstGift: '2023-11-14', lastGift: '2024-12-18' };
  assert.deepEqual(donorTotals(stored, []), same);
  assert.deepEqual(
    donorTotals(stored, [gift('2026-12-01', '30.00', 'Refunded'), { date: null, amount: '5', status: 'Succeeded' }]),
    same
  );
});

test('orders card: Printful drafts are to confirm, never to pack', () => {
  const c = countOrders([
    { source: 'printful', printfulStatus: 'draft' },
    { source: 'printful', printfulStatus: 'draft' },
  ]);
  assert.deepEqual(c, { toPack: 0, toConfirm: 2, stuck: 0, making: 0 });
  const copy = orderCardCopy(c);
  assert.equal(copy.headline, '2 orders to confirm in Printful.');
  assert.equal(copy.needsYou, true);
});

test('orders card: in production asks for nothing, canceled is gone, trouble leads', () => {
  const making = orderCardCopy(countOrders([{ source: 'printful', printfulStatus: 'inprocess' }]));
  assert.equal(making.needsYou, false);
  assert.equal(making.headline, '1 order being made at Printful.');
  assert.equal(orderCardCopy(countOrders([{ source: 'printful', printfulStatus: 'canceled' }])).headline, null);
  const mixed = orderCardCopy(
    countOrders([
      { source: 'inhouse', printfulStatus: null },
      { source: 'printful', printfulStatus: 'failed' },
      { source: 'printful', printfulStatus: null },
    ])
  );
  assert.equal(mixed.headline, '2 orders stuck.');
  assert.match(mixed.lines[1], /1 order to pack and ship/);
});

test('review queue: a waiting photo or a note counts, a saved grade does not', () => {
  assert.equal(kidNeedsReview({ pendingDraft: { profilePhotoUrl: 'https://x/y.jpg' }, hasPendingIntake: false }), true);
  assert.equal(kidNeedsReview({ pendingDraft: {}, hasPendingIntake: true }), true);
  assert.equal(kidNeedsReview({ pendingDraft: {}, hasPendingIntake: false }), false);
});

const ROOT = path.join(__dirname, '..');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });

test('campus login: every endpoint its own pages call stays open', () => {
  const dirs = ['roster', 'sotm', 'messages', 'campus-update', 'login', '_components'];
  const calls = new Set<string>();
  for (const d of dirs) {
    for (const file of walk(path.join(ROOT, 'src/app/admin', d))) {
      const code = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const m of code.matchAll(/['"`](\/api\/admin\/[^'"`?]+)/g)) {
        calls.add(m[1].replace(/\$\{[^}]*\}/g, 'x'));
      }
    }
  }
  assert.ok(calls.size >= 14, `found only ${calls.size} calls`);
  for (const c of calls) assert.equal(campusMayOpen(c), true, c);
});

test('campus login: its pages open, every other admin page is closed', () => {
  const pages = walk(path.join(ROOT, 'src/app/admin'))
    .filter(f => path.basename(f) === 'page.tsx')
    .map(f => '/' + path.relative(path.join(ROOT, 'src/app'), path.dirname(f)).split(path.sep).join('/').replace(/\[[^\]]+\]/g, '7'));
  const open = pages.filter(campusMayOpen).sort();
  assert.deepEqual(open, [
    '/admin/campus-update',
    '/admin/login',
    '/admin/messages',
    '/admin/messages/7/print',
    '/admin/roster',
    '/admin/roster/7',
    '/admin/sotm',
  ]);
  for (const p of [
    '/api/admin/newsletter/send',
    '/api/admin/christmas-email',
    '/api/admin/fulfillment/ship',
    '/api/admin/donor/7/send-email',
    '/api/admin/rosterx',
    '/api/sponsor/notes/upload-url',
  ]) {
    assert.equal(campusMayOpen(p), false, p);
  }
});

test('session role on the Edge: campus, Kevin, an old cookie with no role, and a forged one', async () => {
  const secret = process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || process.env.CRON_SECRET || 'test-cron-secret-0123456789';
  if (!process.env.ADMIN_SESSION_SECRET && !process.env.ADMIN_PASSWORD && !process.env.CRON_SECRET) process.env.CRON_SECRET = secret;
  const cookie = (p: object) => {
    const b = Buffer.from(JSON.stringify(p)).toString('base64url');
    return `${b}.${createHmac('sha256', secret).update(b).digest('hex')}`;
  };
  const exp = Date.now() + 60_000;
  assert.equal(await readSessionRoleEdge(cookie({ iat: 1, exp, role: 'simon' })), 'simon');
  assert.equal(await readSessionRoleEdge(cookie({ iat: 1, exp, role: 'admin' })), 'admin');
  assert.equal(await readSessionRoleEdge(cookie({ iat: 1, exp })), 'admin');
  assert.equal(await readSessionRoleEdge(cookie({ iat: 1, exp: 1, role: 'admin' })), null);
  const [, sig] = cookie({ iat: 1, exp, role: 'simon' }).split('.');
  const forged = Buffer.from(JSON.stringify({ iat: 1, exp, role: 'admin' })).toString('base64url');
  assert.equal(await readSessionRoleEdge(`${forged}.${sig}`), null);
  assert.equal(await readSessionRoleEdge(undefined), null);
});

test('the login gate sits beside app/, where every Next build finds it', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'src/middleware.ts')));
  assert.equal(fs.existsSync(path.join(ROOT, 'middleware.ts')), false);
});

test('admin dates: a bare day is shown as that day, a timestamp in Michigan time', () => {
  assert.equal(formatDay('2025-12-17'), 'Dec 17, 2025');
  assert.equal(formatDay('2025-01-01T00:00:00.000Z'), 'Jan 1, 2025');
  assert.equal(formatDay('2025-12-17T02:30:00.000Z'), 'Dec 16, 2025');
  assert.equal(formatDay(null), '—');
  const thisYear = new Date().toLocaleDateString('en-US', { year: 'numeric', timeZone: 'America/Detroit' });
  assert.equal(formatDay(`${thisYear}-06-15`), 'Jun 15');
  assert.equal(formatDay(`${thisYear}-06-15`, { year: 'always' }), `Jun 15, ${thisYear}`);
});
