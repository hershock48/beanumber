import assert from 'node:assert/strict';
import {
  HAND_NOTE,
  HAND_NOTE_MONTHLY,
  STAY_UPGRADE_ORDER_TYPE,
  STAY_UPGRADE_SESSION_KEY,
  STAY_UPGRADE_WINDOW_DAYS,
  hasStayUpgrade,
  isLiveSubscription,
  isStayUpgradeFor,
  orderLine,
  orderPiecesFromMetadata,
  orderSummary,
  showStayOffer,
  stayUpgradeDrip,
  stayUpgradeNoteUpdates,
  stayUpgradeRefusal,
  withMonthlyNote,
  type StayRow,
} from '../src/lib/stay-upgrade';
import {
  MEET_AND_STAY,
  STAY_OFFER,
  UNKNOWN_ORDER,
  confirmationCopy,
  monthlyActiveCopy,
  supportLine,
} from '../src/lib/stay-upgrade-copy';
import { itemsJsonMetadata } from '../src/lib/items-meta';
import { MONTHLY_NOTE, notesSayMonthly, sameNumberAsFromNotes, sameNumberNote } from '../src/lib/printful/orders-copy';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 7);

// ── Who may be asked ────────────────────────────────────────────────────────

const paidCart = {
  paymentStatus: 'paid',
  mode: 'payment',
  orderType: 'cart',
  customerId: 'cus_1',
  createdUnix: (NOW - DAY) / 1000,
  monthlyCount: 0,
};
assert.equal(stayUpgradeRefusal(paidCart, NOW), null);
// Not paid, or no card on file to charge.
assert.equal(stayUpgradeRefusal({ ...paidCart, paymentStatus: 'unpaid' }, NOW), 'not_paid');
assert.equal(stayUpgradeRefusal({ ...paidCart, customerId: null }, NOW), 'no_customer');
// The order already carries the monthly: a subscription checkout, or an old cart that counted one.
assert.equal(stayUpgradeRefusal({ ...paidCart, mode: 'subscription' }, NOW), 'has_monthly');
assert.equal(stayUpgradeRefusal({ ...paidCart, monthlyCount: 1 }, NOW), 'has_monthly');
// Only the shop's cart. A sponsorship, a Christmas gift, a portal reorder and
// the upgrade's own checkout cannot be upgraded.
for (const orderType of ['sponsorship', 'christmas_gift', 'portal_repeat', 'shirt', 'shirt_plus_monthly', STAY_UPGRADE_ORDER_TYPE, undefined]) {
  assert.equal(stayUpgradeRefusal({ ...paidCart, orderType }, NOW), 'wrong_order', String(orderType));
}
// The window: open on the last day, shut the day after. No date, no ask.
assert.equal(stayUpgradeRefusal({ ...paidCart, createdUnix: (NOW - STAY_UPGRADE_WINDOW_DAYS * DAY) / 1000 }, NOW), null);
assert.equal(stayUpgradeRefusal({ ...paidCart, createdUnix: (NOW - (STAY_UPGRADE_WINDOW_DAYS + 1) * DAY) / 1000 }, NOW), 'too_old');
assert.equal(stayUpgradeRefusal({ ...paidCart, createdUnix: null }, NOW), 'too_old');

// A running subscription: a trial counts, a canceled one does not.
for (const s of ['active', 'trialing', 'past_due']) assert.equal(isLiveSubscription(s), true, s);
for (const s of ['canceled', 'incomplete', 'incomplete_expired', 'unpaid', 'paused', '', null, undefined]) assert.equal(isLiveSubscription(s), false, String(s));

// "Already added" means a running subscription that names this very order.
const upgrade = (status: string, order = 'cs_order') => ({
  status,
  metadata: { order_type: STAY_UPGRADE_ORDER_TYPE, [STAY_UPGRADE_SESSION_KEY]: order },
});
assert.equal(isStayUpgradeFor(upgrade('trialing'), 'cs_order'), true);
assert.equal(isStayUpgradeFor(upgrade('active'), 'cs_order'), true);
assert.equal(isStayUpgradeFor(upgrade('canceled'), 'cs_order'), false);
assert.equal(isStayUpgradeFor(upgrade('trialing', 'cs_other'), 'cs_order'), false);
assert.equal(isStayUpgradeFor(upgrade('trialing', ''), ''), false);
// A kid-page sponsorship that came from the same order is a different thing.
assert.equal(isStayUpgradeFor({ status: 'active', metadata: { order_type: 'sponsorship', [STAY_UPGRADE_SESSION_KEY]: 'cs_order' } }, 'cs_order'), false);
assert.equal(isStayUpgradeFor({ status: 'active', metadata: null }, 'cs_order'), false);
assert.equal(hasStayUpgrade([upgrade('canceled'), upgrade('trialing', 'cs_other')], 'cs_order'), false);
assert.equal(hasStayUpgrade([upgrade('canceled'), upgrade('trialing')], 'cs_order'), true);
assert.equal(hasStayUpgrade([], 'cs_order'), false);

// The ask shows for an eligible order, and hides once added or for a sponsor.
// A failed sponsor lookup (null) shows it: the route is the guard.
assert.equal(showStayOffer({ refusal: null, stayAdded: false, activeSponsor: false }), true);
assert.equal(showStayOffer({ refusal: null, stayAdded: false, activeSponsor: null }), true);
assert.equal(showStayOffer({ refusal: null, stayAdded: false, activeSponsor: true }), false);
assert.equal(showStayOffer({ refusal: null, stayAdded: true, activeSponsor: false }), false);
assert.equal(showStayOffer({ refusal: 'has_monthly', stayAdded: false, activeSponsor: false }), false);
assert.equal(showStayOffer({ refusal: 'too_old', stayAdded: false, activeSponsor: null }), false);

// ── What is in the order ────────────────────────────────────────────────────

const cart = (items: Array<Record<string, unknown>>, extra: Record<string, string> = {}): Record<string, string> => ({
  order_type: 'cart',
  ...itemsJsonMetadata(JSON.stringify(items.map((it, i) => ({ i, m: 0, z: 'One size', ...it })))),
  ...extra,
});

// A mug: printed to order, number on the side.
let pieces = orderPiecesFromMetadata(cart([{ s: 'mug' }]));
assert.deepEqual(pieces.map(p => [p.productId, p.source, p.monthly]), [['mug', 'printful', false]]);
assert.deepEqual(orderSummary(pieces), { count: 1, numbers: 1, piece: 'mug', where: 'on the side', made: 'printful', handCount: 0 });
assert.deepEqual(orderLine(pieces), { name: 'Mug', color: '', size: '' });

// A tee prints at Printful since 2026-12-07. Its name is its color, said once.
pieces = orderPiecesFromMetadata(cart([{ s: 'onyx', z: 'L' }]));
assert.equal(pieces[0].source, 'printful');
assert.deepEqual(orderSummary(pieces), { count: 1, numbers: 1, piece: 'shirt', where: 'on the back', made: 'printful', handCount: 0 });
// The same tee sold at the booth comes off Kevin's pile.
const booth = orderPiecesFromMetadata(cart([{ s: 'onyx', z: 'L' }], { sold_in_person: 'true' }));
assert.equal(booth[0].source, 'inhouse');
assert.deepEqual(orderSummary(booth), { count: 1, numbers: 1, piece: 'shirt', where: 'on the back', made: 'hand', handCount: 1 });
assert.equal(orderLine(pieces)?.size, 'L');
assert.equal(orderLine(pieces)?.color, '');

// A hoodie with its color, and the monthly read off the line.
pieces = orderPiecesFromMetadata(cart([{ s: 'hoodie', c: 'Sport Grey', z: 'XL', m: 1 }]));
assert.equal(pieces[0].monthly, true);
assert.deepEqual(orderLine(pieces), { name: 'Hoodie', color: 'Sport Grey', size: 'XL' });

// A hoodie and its sticker: two pieces, one number, not one place.
pieces = orderPiecesFromMetadata(cart([{ s: 'hoodie', z: 'M' }, { s: 'sticker' }]));
assert.deepEqual(orderSummary(pieces), { count: 2, numbers: 1, piece: null, where: null, made: 'printful', handCount: 0 });
assert.deepEqual(orderLine(pieces), { name: '2 pieces', color: '', size: '' });

// Two mugs: the same piece twice, each its own number.
assert.deepEqual(orderSummary(orderPiecesFromMetadata(cart([{ s: 'mug' }, { s: 'mug' }]))), {
  count: 2, numbers: 2, piece: 'mug', where: 'on the side', made: 'printful', handCount: 0,
});

// A hand-pressed shirt (an id the catalog no longer has) with a mug: both makers.
const mixed = orderSummary(orderPiecesFromMetadata(cart([{ s: 'retired-thing', z: 'L' }, { s: 'mug' }])));
assert.equal(mixed.made, 'mixed');
assert.equal(mixed.handCount, 1);
assert.equal(mixed.piece, null);

// A booth sale is handed over, whatever the piece.
assert.equal(orderPiecesFromMetadata(cart([{ s: 'hoodie', z: 'M' }], { sold_in_person: 'true' }))[0].source, 'inhouse');
// An id the catalog no longer has is a hand-pressed shirt, as the webhook treats it.
pieces = orderPiecesFromMetadata(cart([{ s: 'retired-thing', z: 'M' }]));
assert.equal(pieces[0].source, 'inhouse');
assert.equal(orderSummary(pieces).piece, 'shirt');
// A long cart split across metadata keys reads back whole.
const long = cart(Array.from({ length: 14 }, () => ({ s: 'hoodie', c: 'Sport Grey', z: 'XL', k: 1234 })));
assert.ok(long.items_json_2, 'the long cart should have split');
assert.equal(orderPiecesFromMetadata(long).length, 14);
// The old single-shirt sessions are one hand-pressed shirt.
assert.deepEqual(orderSummary(orderPiecesFromMetadata({ order_type: 'shirt', shirt_size: 'M' })).made, 'hand');
assert.equal(orderPiecesFromMetadata({ order_type: 'shirt_plus_monthly' })[0].monthly, true);
// Unreadable, or not an order: nothing is claimed.
assert.deepEqual(orderPiecesFromMetadata({ order_type: 'cart', items_json: '{not json' }), []);
assert.deepEqual(orderPiecesFromMetadata({ order_type: 'sponsorship' }), []);
assert.deepEqual(orderPiecesFromMetadata(null), []);
assert.deepEqual(orderSummary([]), UNKNOWN_ORDER);
assert.equal(orderLine([]), null);

// ── What the page says ──────────────────────────────────────────────────────

const say = (items: Array<Record<string, unknown>>) => confirmationCopy(orderSummary(orderPiecesFromMetadata(cart(items))));
const all = (c: ReturnType<typeof confirmationCopy>) => [c.headline, c.lead, ...c.steps].join(' ');

// The bug this fixes: a mug buyer was told "Your shirt is being made. I press each one by hand".
let c = say([{ s: 'mug' }]);
assert.equal(c.headline, 'Your mug is being made.');
assert.match(c.lead, /printed to order by our print partner/);
assert.match(c.lead, /find the number on the side/);
assert.doesNotMatch(all(c), /shirt|by hand|\bI\b|I’ll|pressed/);

// Each piece is named, and its number is where that piece carries it.
for (const [id, piece, where] of [
  ['hoodie', 'hoodie', 'on the back'],
  ['crewneck', 'crewneck', 'on the back'],
  ['long-sleeve', 'long sleeve', 'on the back'],
  ['baby-one-piece', 'one-piece', 'on the back'],
  ['tote', 'tote', 'on the back'],
  ['ornament', 'ornament', 'on the back'],
  ['sticker', 'sticker', 'on it'],
  ['gold', 'shirt', 'on the back'],
]) {
  c = say([{ s: id }]);
  assert.equal(c.headline, `Your ${piece} is being made.`, id);
  assert.ok(c.lead.includes(`find the number ${where}`), id);
  assert.ok(c.steps[2].includes(`When your ${piece} arrives, find the number ${where}.`), id);
  assert.match(c.steps[0], /printed to order by our print partner/, id);
  // "we" everywhere a piece is printed to order: Kevin's own "I" is the hand-pressed line only.
  assert.doesNotMatch(all(c), /\bI\b|I’ll|by hand/, id);
}

// A tee prints at Printful since 2026-12-07, so it reads like every other piece.
c = say([{ s: 'onyx', z: 'L' }]);
assert.equal(c.headline, 'Your shirt is being made.');
assert.match(c.lead, /printed to order by our print partner/);
assert.doesNotMatch(all(c), /\bI\b|I’ll|by hand/);

// Only a hand-pressed shirt keeps "I press each one by hand": a booth
// sale, or an older order (jade is a colorway the catalog no longer has).
const sayBooth = (items: Array<Record<string, unknown>>) =>
  confirmationCopy(orderSummary(orderPiecesFromMetadata(cart(items, { sold_in_person: 'true' }))));
c = sayBooth([{ s: 'onyx', z: 'L' }]);
assert.equal(c.headline, 'Your shirt is being made.');
assert.match(c.lead, /^I press each one by hand/);
assert.match(c.steps[0], /I press each one by hand/);
assert.doesNotMatch(all(c), /print partner/);
c = sayBooth([{ s: 'onyx', z: 'L' }, { s: 'onyx', z: 'M' }]);
assert.equal(c.headline, 'Your shirts are being made.');
assert.match(c.lead, /^I press each one by hand/);

// Several of one piece, a mix, a shared number.
assert.equal(say([{ s: 'mug' }, { s: 'mug' }]).headline, 'Your mugs are being made.');
c = say([{ s: 'hoodie', z: 'M' }, { s: 'mug' }]);
assert.equal(c.headline, 'Your order is being made.');
assert.match(c.lead, /Every piece has its own number/);
assert.match(c.steps[1], /Each piece ships on its own/);
c = say([{ s: 'hoodie', z: 'M' }, { s: 'sticker' }]);
assert.equal(c.headline, 'Your order is being made.');
assert.match(c.lead, /They carry the same number/);
assert.match(c.steps[2], /It is the same number on every piece/);
c = say([{ s: 'hoodie', z: 'M' }, { s: 'mug' }, { s: 'sticker' }]);
assert.match(c.lead, /A sticker carries the same number as the piece it came with/);

// A hand-pressed tee with a printed piece says both, each in its own voice.
c = say([{ s: 'jade', z: 'L' }, { s: 'mug' }]);
assert.equal(c.headline, 'Your order is being made.');
assert.match(c.lead, /^I press your shirt by hand\. The rest is printed to order by our print partner/);
assert.match(say([{ s: 'jade', z: 'L' }, { s: 'jade', z: 'M' }, { s: 'mug' }]).lead, /^I press your shirts by hand\./);

// An order we could not read claims nothing about who makes it.
c = confirmationCopy(UNKNOWN_ORDER);
assert.equal(c.headline, 'Your order is being made.');
assert.doesNotMatch(all(c), /by hand|print partner|shirt/);

// The line Kevin changed, and the ask, word for word.
assert.equal(MEET_AND_STAY, 'The number is how you meet them. $25 a month is how you stay.');
assert.equal(STAY_OFFER.heading, 'Stay in their life.');
assert.equal(STAY_OFFER.terms, '$25 a month, starting 30 days from now. Cancel anytime.');
assert.equal(STAY_OFFER.button, 'Yes, stay · $25/mo');
assert.match(STAY_OFFER.body, /Write to your kid and see their handwritten replies/);
assert.match(STAY_OFFER.body, /photos, report cards and campus updates/);
// It promises nothing about the shipping already paid.
assert.doesNotMatch(Object.values(STAY_OFFER).join(' '), /shipping|refund|free/i);

// The active block: 30 days out for the one added here, the cart's own totals otherwise.
assert.equal(monthlyActiveCopy({ stayAdded: true, monthlyCount: 0 }).heading, 'Your monthly sponsorship is active.');
assert.match(monthlyActiveCopy({ stayAdded: true, monthlyCount: 0 }).charge, /^Your first \$25 is charged 30 days from now/);
assert.match(monthlyActiveCopy({ stayAdded: false, monthlyCount: 1 }).charge, /^Another \$25 will be charged each month/);
assert.match(monthlyActiveCopy({ stayAdded: false, monthlyCount: 2 }).charge, /^\$50 \(\$25 for each of 2 kids\)/);

// House rules for every string a buyer can be shown here: no em dash, no
// "just" or "simply", no number named, a sponsor never called a shirt buyer.
const everything: string[] = [MEET_AND_STAY, ...Object.values(STAY_OFFER), supportLine(true), supportLine(false)];
for (const o of [
  [{ s: 'mug' }], [{ s: 'sticker' }], [{ s: 'hoodie' }], [{ s: 'onyx' }], [{ s: 'onyx' }, { s: 'onyx' }],
  [{ s: 'mug' }, { s: 'mug' }], [{ s: 'hoodie' }, { s: 'sticker' }], [{ s: 'hoodie' }, { s: 'mug' }, { s: 'sticker' }],
  [{ s: 'onyx' }, { s: 'mug' }], [{ s: 'jade' }], [{ s: 'jade' }, { s: 'jade' }], [{ s: 'jade' }, { s: 'mug' }],
]) everything.push(all(say(o)));
everything.push(all(confirmationCopy(UNKNOWN_ORDER)));
for (const m of [{ stayAdded: true, monthlyCount: 0 }, { stayAdded: false, monthlyCount: 1 }, { stayAdded: false, monthlyCount: 3 }]) {
  everything.push(Object.values(monthlyActiveCopy(m)).join(' '));
}
for (const text of everything) {
  assert.doesNotMatch(text, /—|–/, text);
  assert.doesNotMatch(text, /\b(just|simply)\b/i, text);
  assert.doesNotMatch(text, /#\s?\d/, text);
  assert.doesNotMatch(text, /generous|empower/i, text);
}

// ── Marking the order's rows ────────────────────────────────────────────────

// Printful: the marker goes where the cart puts it, before the same-number note.
assert.equal(withMonthlyNote('Printful dropship', 'printful'), `Printful dropship ${MONTHLY_NOTE}`);
const follower = `Printful dropship${sameNumberNote('hoodie')}`;
assert.equal(withMonthlyNote(follower, 'printful'), `Printful dropship ${MONTHLY_NOTE}${sameNumberNote('hoodie')}`);
// ...which is exactly what the cart writes for a monthly sticker, so both readers still work.
assert.equal(notesSayMonthly(withMonthlyNote(follower, 'printful')), true);
assert.equal(sameNumberAsFromNotes(withMonthlyNote(follower, 'printful')), 'hoodie');
// The gift note and a picked number ride below the first line, untouched. A gift note cannot fake the marker.
const withGift = 'Printful dropship\nGift note: to my +monthly friend\nPicked number: 512';
assert.equal(withMonthlyNote(withGift, 'printful'), `Printful dropship ${MONTHLY_NOTE}\nGift note: to my +monthly friend\nPicked number: 512`);
// The booth prefix stays in front.
assert.equal(withMonthlyNote('[Market — handed at booth] Printful dropship', 'printful'), `[Market — handed at booth] Printful dropship ${MONTHLY_NOTE}`);
// Already marked: unchanged. Notes Kevin rewrote by hand still get the marker.
assert.equal(withMonthlyNote(`Printful dropship ${MONTHLY_NOTE}`, 'printful'), `Printful dropship ${MONTHLY_NOTE}`);
assert.equal(notesSayMonthly(withMonthlyNote('resubmitted by Kevin', 'printful')), true);
assert.equal(notesSayMonthly(withMonthlyNote(null, 'printful')), true);
// Hand-pressed: the cart's own "monthly opt-in" wording.
assert.equal(withMonthlyNote(HAND_NOTE, 'inhouse'), HAND_NOTE_MONTHLY);
assert.equal(withMonthlyNote(`${HAND_NOTE}\nGift note: hi`, 'inhouse'), `${HAND_NOTE_MONTHLY}\nGift note: hi`);
assert.equal(withMonthlyNote(HAND_NOTE_MONTHLY, 'inhouse'), HAND_NOTE_MONTHLY);
assert.equal(withMonthlyNote(`[Market — handed at booth] ${HAND_NOTE}`, 'inhouse'), `[Market — handed at booth] ${HAND_NOTE_MONTHLY}`);
assert.match(withMonthlyNote('something Kevin typed', 'inhouse'), /^something Kevin typed \(monthly opt-in added after checkout\)$/);

const row = (id: string, itemIndex: number, productId: string, source = 'printful', notes?: string): StayRow => ({
  id, itemIndex, productId, source,
  notes: notes ?? (source === 'printful' ? 'Printful dropship' : HAND_NOTE),
});
const ids = (rows: StayRow[]) => stayUpgradeNoteUpdates(rows).map(u => u.id);

// One piece: that row.
assert.deepEqual(stayUpgradeNoteUpdates([row('a', 0, 'mug')]), [{ id: 'a', notes: `Printful dropship ${MONTHLY_NOTE}` }]);
assert.deepEqual(stayUpgradeNoteUpdates([row('a', 0, 'onyx', 'inhouse')]), [{ id: 'a', notes: HAND_NOTE_MONTHLY }]);
// One sponsorship goes on one number: the first piece with its own. The second piece keeps its own.
assert.deepEqual(ids([row('a', 0, 'hoodie'), row('b', 1, 'mug')]), ['a']);
// Cart order decides, whatever order the rows come back in.
assert.deepEqual(ids([row('b', 1, 'mug'), row('a', 0, 'hoodie')]), ['a']);
// A sticker that shares the piece's number is marked with it, as the cart marks it.
assert.deepEqual(ids([row('a', 0, 'hoodie'), row('b', 1, 'sticker', 'printful', follower)]), ['a', 'b']);
// The sticker listed first still follows the hoodie: the hoodie carries it, the sticker rides along.
assert.deepEqual(ids([row('s', 0, 'sticker', 'printful', follower), row('h', 1, 'hoodie')]).sort(), ['h', 's']);
// Two pieces, a sticker each: only the first piece and its own sticker.
assert.deepEqual(
  ids([row('h', 0, 'hoodie'), row('c', 1, 'crewneck'), row('s1', 2, 'sticker', 'printful', follower), row('s2', 3, 'sticker', 'printful', `Printful dropship${sameNumberNote('crewneck')}`)]),
  ['h', 's1']
);
// A hand-pressed tee first: it carries the monthly, in its own wording. A sticker cannot follow a tee.
assert.deepEqual(stayUpgradeNoteUpdates([row('t', 0, 'onyx', 'inhouse'), row('s', 1, 'sticker')]), [{ id: 't', notes: HAND_NOTE_MONTHLY }]);
// A webhook retry: the rows are already marked, so nothing is written.
const once = [row('a', 0, 'hoodie'), row('b', 1, 'sticker', 'printful', follower)];
const marked = once.map(r => ({ ...r, notes: stayUpgradeNoteUpdates(once).find(u => u.id === r.id)?.notes ?? r.notes }));
assert.deepEqual(stayUpgradeNoteUpdates(marked), []);
assert.deepEqual(stayUpgradeNoteUpdates([]), []);

// ── The follow-up emails ────────────────────────────────────────────────────

const TODAY = '2026-12-07';
// From the shirt-only series: same stage, same date, the cart monthly series from here on.
assert.deepEqual(stayUpgradeDrip({ pipeline: 'shirt_nurture', stage: 0, nextSend: '2026-12-15' }, TODAY), { pipeline: 'shirt_sponsor', stage: 0, nextSend: '2026-12-15' });
assert.deepEqual(stayUpgradeDrip({ pipeline: 'shirt_nurture', stage: 2, nextSend: '2026-12-20' }, TODAY), { pipeline: 'shirt_sponsor', stage: 2, nextSend: '2026-12-20' });
assert.deepEqual(stayUpgradeDrip({ pipeline: 'shirt_nurture_inperson', stage: 1, nextSend: null }, TODAY), { pipeline: 'shirt_sponsor', stage: 1, nextSend: '2026-12-17' });
// Already in a sponsor series: left alone. Never the kid-page sponsor series.
assert.equal(stayUpgradeDrip({ pipeline: 'shirt_sponsor', stage: 1, nextSend: '2026-12-10' }, TODAY), null);
assert.equal(stayUpgradeDrip({ pipeline: 'sponsor_onboard', stage: 0, nextSend: '2026-12-10' }, TODAY), null);
// Anyone else starts it the way the cart does: stage 0, ten days out.
for (const pipeline of ['', null, undefined, 'monthly_donor', 'donor_convert']) {
  assert.deepEqual(stayUpgradeDrip({ pipeline, stage: 2, nextSend: '2026-12-09' }, TODAY), { pipeline: 'shirt_sponsor', stage: 0, nextSend: '2026-12-17' }, String(pipeline));
}
for (const p of ['shirt_nurture', 'shirt_nurture_inperson', '', 'monthly_donor']) {
  assert.notEqual(stayUpgradeDrip({ pipeline: p, stage: 0, nextSend: null }, TODAY)?.pipeline, 'sponsor_onboard');
}

console.log('stay-upgrade: ok');
