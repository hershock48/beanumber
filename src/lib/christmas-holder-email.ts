/**
 * Christmas 2026: one personal email to every person who holds a
 * number, about their kid.
 *
 * Kevin, 2026-12-04: the number page is each giver's way in, so the
 * email names their kid, shows the kid's photo, and has one button to
 * that kid's page. The button signs them in with one tap (the same
 * signed callback the campus newsletter uses), so the Christmas card
 * composer is ready when the page opens.
 *
 * The same email asks each person to confirm the number we have on
 * file. We changed systems this year (Airtable to Postgres, market
 * sales typed in by hand), so some records are wrong or missing. The
 * "That's not my number" link opens /number-check, which sends Kevin
 * the correction. Nothing is changed automatically: Kevin never
 * assigns numbers (CLAUDE.md), he fixes a record the holder reported.
 *
 * Who gets it: everyone with an Active or Holder sponsorship, a
 * Cancelled one that still carries a claimed number (cancelling never
 * frees the number), every shirt buyer in fulfillments, and every
 * children.shirt_buyer_email. One email per person, every kid in it.
 *
 * Three waves, each sent at most once per person (communications
 * rows with email_type "Christmas 2026 <wave>"):
 *   first     everyone
 *   reminder  people who have not given and have not sent a card
 *   last      people who have not given
 *
 * The gift is pooled (lib/christmas.ts): copy says "$30 buys {kid} a
 * Christmas present" and "every kid gets the same present from one
 * fund", the same words the kid page uses. Never that this gift goes
 * to this kid.
 */
import { and, eq, gte, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import {
  children as childrenTable,
  communications as communicationsTable,
  donations as donationsTable,
  fulfillments as fulfillmentsTable,
  kidMessages as kidMessagesTable,
  sponsorships as sponsorshipsTable,
  auditLog as auditLogTable,
} from '@/lib/db/schema';
import { resolveShirtNumberForClaim } from '@/lib/claim-resolve';
import { CANONICAL_ROSTER_MAX } from '@/lib/roster-config';
import { CHRISTMAS, christmasClosesLabel, christmasIsOpen } from '@/lib/christmas';
import { makeNumberCheckToken, makeRecoveryToken } from '@/lib/recovery-tokens';
import { sendEmail } from '@/lib/email';
import { buildUnsubscribeUrl } from '@/lib/unsubscribe-token';
import { emailsThatUnsubscribed } from '@/lib/unsubscribes';
import { logger } from '@/lib/logger';
import { BAN_INBOX_EMAILS } from '@/lib/number-status-rules';
import { greetingName } from '@/lib/greeting-name';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';

// Same window as the campus newsletter's sign-in links.
const SIGN_IN_TTL_SECONDS = 30 * 24 * 60 * 60;

// BAN's own inbox. Market sales were typed in under it, so it shows
// up holding numbers that belong to people who paid cash at the booth.
// Same list the claim guard skips (lib/number-status-rules).
const NEVER_EMAIL = new Set(BAN_INBOX_EMAILS);

export type ChristmasWave = 'first' | 'reminder' | 'last';
export const CHRISTMAS_WAVES: ChristmasWave[] = ['first', 'reminder', 'last'];

export function waveEmailType(wave: ChristmasWave): string {
  return `Christmas ${CHRISTMAS.year} ${wave}`;
}

/** The audit_log table_name for reports from /number-check. */
export const NUMBER_REPORT_TABLE = 'number_report';

export interface HolderKid {
  /** The number the link goes to: the shirt's number when they hold
   *  it, the kid's roster number when they only sponsor the kid. */
  number: number;
  /** Null when no kid resolves for the number. */
  firstName: string | null;
  photoUrl: string | null;
  /** True when we believe this number is printed on their shirt. */
  holds: boolean;
  /** For the one-tap sign-in link. Null for shirt buyers who have no
   *  sponsorship row yet: their link is the plain kid page. */
  sponsorCode: string | null;
}

export interface HolderRecipient {
  email: string;
  firstName: string;
  kids: HolderKid[];
  gave: boolean;
  sentCard: boolean;
  reportedNumber: boolean;
  /** Numbers they bought that someone else has since claimed: a gift
   *  that reached its person. Counted so a buyer who gave every shirt
   *  away isn't asked for "the number on your shirt". */
  passedOn: number;
}

// ─── Building the list ──────────────────────────────────────────

type KidInfo = {
  firstName: string | null;
  photoUrl: string | null;
  canonicalKey: string;
};

// "Anonymous" from checkout's give-anonymously box is not a name to
// greet anyone by (three people on 2026-12-04's list); see lib/greeting-name.
const firstNameOf = greetingName;

function legacyNumber(childIdLegacy: string | null): number | null {
  const m = /^HSP\/BAN-(\d+)$/.exec(childIdLegacy || '');
  return m ? Number(m[1]) : null;
}

/**
 * Everyone who should get the Christmas email, with their kids.
 * Pass `onlyEmail` to build one person's entry (the /number-check page).
 */
export async function buildChristmasRecipients(
  onlyEmail?: string
): Promise<HolderRecipient[]> {
  const only = onlyEmail ? onlyEmail.trim().toLowerCase() : null;

  const sponsorRows = await db
    .select({
      email: sponsorshipsTable.sponsorEmail,
      name: sponsorshipsTable.sponsorName,
      code: sponsorshipsTable.sponsorCode,
      status: sponsorshipsTable.status,
      childId: sponsorshipsTable.childId,
      childIdLegacy: sponsorshipsTable.childIdLegacy,
      claimed: sponsorshipsTable.claimedShirtNumber,
    })
    .from(sponsorshipsTable)
    .where(
      and(
        isNotNull(sponsorshipsTable.sponsorEmail),
        or(
          inArray(sponsorshipsTable.status, ['Active', 'Holder']),
          and(
            eq(sponsorshipsTable.status, 'Cancelled'),
            isNotNull(sponsorshipsTable.claimedShirtNumber)
          )
        ),
        only ? sql`lower(${sponsorshipsTable.sponsorEmail}) = ${only}` : undefined
      )
    );

  const orderRows = await db
    .select({
      email: fulfillmentsTable.buyerEmail,
      name: fulfillmentsTable.buyerName,
      number: fulfillmentsTable.orderNumber,
    })
    .from(fulfillmentsTable)
    .where(
      and(
        isNotNull(fulfillmentsTable.buyerEmail),
        only ? sql`lower(${fulfillmentsTable.buyerEmail}) = ${only}` : undefined
      )
    );

  const buyerRows = await db
    .select({
      email: childrenTable.shirtBuyerEmail,
      name: childrenTable.shirtBuyerName,
      number: childrenTable.shirtNumber,
    })
    .from(childrenTable)
    .where(
      and(
        isNotNull(childrenTable.shirtBuyerEmail),
        isNotNull(childrenTable.shirtNumber),
        only ? sql`lower(${childrenTable.shirtBuyerEmail}) = ${only}` : undefined
      )
    );

  // Who has claimed each number, across everyone (not only `only`).
  // A shirt bought by one email and claimed by another was a gift, and
  // the claimer holds it now (Kevin, 2026-12-04: Chad Crosby bought ten
  // and may have handed them out). Same rows the claim guard counts:
  // the claimed number, or a per-number cycle identity.
  const claimRows = await db
    .select({
      email: sponsorshipsTable.sponsorEmail,
      claimed: sponsorshipsTable.claimedShirtNumber,
      childIdLegacy: sponsorshipsTable.childIdLegacy,
    })
    .from(sponsorshipsTable)
    .where(
      and(
        isNotNull(sponsorshipsTable.sponsorEmail),
        inArray(sponsorshipsTable.status, ['Active', 'Holder', 'Cancelled']),
        or(
          isNotNull(sponsorshipsTable.claimedShirtNumber),
          sql`${sponsorshipsTable.childIdLegacy} ~ '^HSP/BAN-[0-9]+$'`
        )
      )
    );
  const claimedBy = new Map<number, Set<string>>();
  for (const r of claimRows) {
    const fromLegacy = legacyNumber(r.childIdLegacy);
    const n =
      r.claimed ?? (fromLegacy != null && fromLegacy > CANONICAL_ROSTER_MAX ? fromLegacy : null);
    if (n == null || !r.email) continue;
    // BAN's own inbox claimed market-sale shirts on buyers' behalf; those
    // claims never take a number away from the person who bought it.
    if (NEVER_EMAIL.has(r.email.trim().toLowerCase())) continue;
    const set = claimedBy.get(n) ?? new Set<string>();
    set.add(r.email.trim().toLowerCase());
    claimedBy.set(n, set);
  }
  // Numbers Kevin released from an email on /admin/numbers: that person
  // told us it isn't their shirt, so their order or roster row for it
  // no longer puts it in their email.
  const releaseRows = await db
    .select({ fields: auditLogTable.changedFields })
    .from(auditLogTable)
    .where(eq(auditLogTable.tableName, 'number_release'));
  const released = new Set<string>();
  for (const r of releaseRows) {
    const f = (r.fields || {}) as { email?: unknown; number?: unknown };
    if (typeof f.email === 'string' && typeof f.number === 'number') {
      released.add(`${f.email.trim().toLowerCase()}|${f.number}`);
    }
  }
  const wasReleased = (email: string, n: number): boolean =>
    released.has(`${email.trim().toLowerCase()}|${n}`);

  const passedOnBy = new Map<string, Set<number>>();
  /** True when someone other than `email` has claimed number `n`. */
  const claimedByOther = (email: string, n: number): boolean => {
    const set = claimedBy.get(n);
    if (!set) return false;
    const key = email.trim().toLowerCase();
    if (set.has(key)) return false;
    const mine = passedOnBy.get(key) ?? new Set<number>();
    mine.add(n);
    passedOnBy.set(key, mine);
    return true;
  };

  // Kid rows behind sponsorships that carry no claimed number.
  const uuids = Array.from(
    new Set(sponsorRows.filter(r => r.claimed == null && r.childId).map(r => r.childId as string))
  );
  const legacies = Array.from(
    new Set(
      sponsorRows
        .filter(r => r.claimed == null && !r.childId && r.childIdLegacy)
        .map(r => r.childIdLegacy as string)
    )
  );
  const kidRows =
    uuids.length || legacies.length
      ? await db
          .select({
            id: childrenTable.id,
            childId: childrenTable.childId,
            shirtNumber: childrenTable.shirtNumber,
            buyerEmail: childrenTable.shirtBuyerEmail,
          })
          .from(childrenTable)
          .where(
            or(
              uuids.length ? inArray(childrenTable.id, uuids) : undefined,
              legacies.length ? inArray(childrenTable.childId, legacies) : undefined
            )
          )
      : [];
  const kidByUuid = new Map(kidRows.map(k => [k.id, k]));
  const kidByLegacy = new Map(kidRows.map(k => [k.childId, k]));

  type Entry = { number: number; holds: boolean; sponsorCode: string | null };
  const people = new Map<string, { firstName: string; entries: Entry[] }>();
  const person = (email: string, name: string | null) => {
    const key = email.trim().toLowerCase();
    let p = people.get(key);
    if (!p) {
      p = { firstName: '', entries: [] };
      people.set(key, p);
    }
    if (!p.firstName && name) p.firstName = firstNameOf(name);
    return p;
  };

  for (const r of sponsorRows) {
    if (!r.email) continue;
    const p = person(r.email, r.name);
    // The one-tap link only signs in Active and Holder codes
    // (/api/sponsor/recover/callback); a Cancelled code would land on an
    // error page, so those people get the plain kid page.
    const code = r.status === 'Active' || r.status === 'Holder' ? r.code || null : null;
    if (r.claimed != null) {
      // A cancelled claim someone else has since claimed is theirs now.
      if (r.status === 'Cancelled' && claimedByOther(r.email, r.claimed)) continue;
      p.entries.push({ number: r.claimed, holds: true, sponsorCode: code });
      continue;
    }
    const fromLegacy = legacyNumber(r.childIdLegacy);
    if (fromLegacy != null && fromLegacy > CANONICAL_ROSTER_MAX) {
      // A per-number cycle identity: only a claim writes these.
      p.entries.push({ number: fromLegacy, holds: true, sponsorCode: code });
      continue;
    }
    const kid =
      (r.childId ? kidByUuid.get(r.childId) : undefined) ||
      (r.childIdLegacy ? kidByLegacy.get(r.childIdLegacy) : undefined);
    if (kid?.shirtNumber != null) {
      const holds =
        r.status === 'Holder' ||
        (kid.buyerEmail || '').trim().toLowerCase() === r.email.trim().toLowerCase();
      p.entries.push({ number: kid.shirtNumber, holds, sponsorCode: code });
    }
    // No number and no kid: the person still gets the email, and the
    // email asks for the number on their shirt.
  }
  for (const r of orderRows) {
    if (!r.email) continue;
    const p = person(r.email, r.name);
    if (r.number == null || r.number <= 0 || wasReleased(r.email, r.number)) continue;
    if (!claimedByOther(r.email, r.number)) {
      p.entries.push({ number: r.number, holds: true, sponsorCode: null });
    }
  }
  for (const r of buyerRows) {
    if (!r.email || r.number == null) continue;
    const p = person(r.email, r.name);
    if (wasReleased(r.email, r.number)) continue;
    if (claimedByOther(r.email, r.number)) continue;
    p.entries.push({ number: r.number, holds: true, sponsorCode: null });
  }

  // Resolve every number to its kid once.
  const kidInfo = new Map<number, KidInfo | null>();
  const allNumbers = Array.from(
    new Set(Array.from(people.values()).flatMap(p => p.entries.map(e => e.number)))
  );
  for (const n of allNumbers) {
    try {
      const resolved = await resolveShirtNumberForClaim(n);
      kidInfo.set(
        n,
        resolved
          ? {
              firstName: resolved.firstName || null,
              photoUrl: resolved.canonicalRow.profilePhotoUrl || null,
              canonicalKey: resolved.canonicalRow.id,
            }
          : null
      );
    } catch (err) {
      logger.warn('[christmas-email] number did not resolve', {
        number: n,
        error: err instanceof Error ? err.message : String(err),
      });
      kidInfo.set(n, null);
    }
  }

  const emails = Array.from(people.keys());
  const [gaveSet, cardSet, reportedSet] = await Promise.all([
    emailsThatGave(emails),
    emailsThatSentCards(emails),
    emailsThatReported(emails),
  ]);

  const out: HolderRecipient[] = [];
  for (const [email, p] of people) {
    // One entry per number. A number held in any row is held.
    const byNumber = new Map<number, Entry>();
    for (const e of p.entries) {
      const prev = byNumber.get(e.number);
      if (!prev) {
        byNumber.set(e.number, { ...e });
      } else {
        prev.holds = prev.holds || e.holds;
        prev.sponsorCode = prev.sponsorCode || e.sponsorCode;
      }
    }
    // A kid they hold a number for never also shows under the kid's
    // roster number (the $25/mo row behind a claimed cycle number
    // points at the canonical kid, whose roster number is someone
    // else's shirt). Same rule as the campus newsletter.
    const heldKids = new Set(
      Array.from(byNumber.values())
        .filter(e => e.holds)
        .map(e => kidInfo.get(e.number)?.canonicalKey)
        .filter((k): k is string => !!k)
    );
    const kids: HolderKid[] = [];
    for (const e of byNumber.values()) {
      const info = kidInfo.get(e.number) ?? null;
      if (!e.holds && info && heldKids.has(info.canonicalKey)) continue;
      kids.push({
        number: e.number,
        firstName: info?.firstName ?? null,
        photoUrl: info?.photoUrl ?? null,
        holds: e.holds,
        sponsorCode: e.sponsorCode,
      });
    }
    // Held numbers first, then lowest number.
    kids.sort((a, b) => Number(b.holds) - Number(a.holds) || a.number - b.number);
    // A sign-in code from any of their rows works for every kid link:
    // the session is the person, the page matches them by email.
    const anyCode = kids.find(k => k.sponsorCode)?.sponsorCode ?? null;
    for (const k of kids) if (!k.sponsorCode) k.sponsorCode = anyCode;

    if (NEVER_EMAIL.has(email)) continue;
    out.push({
      email,
      firstName: p.firstName,
      kids,
      gave: gaveSet.has(email),
      sentCard: cardSet.has(email),
      reportedNumber: reportedSet.has(email),
      // A number they still hold under another row isn't passed on.
      passedOn: Array.from(passedOnBy.get(email) ?? []).filter(n => !byNumber.has(n)).length,
    });
  }
  out.sort((a, b) => a.email.localeCompare(b.email));
  return out;
}

async function emailsThatGave(emails: string[]): Promise<Set<string>> {
  if (!emails.length) return new Set();
  const rows = await db
    .select({ e: sql<string>`lower(${donationsTable.donorEmailAtDonation})` })
    .from(donationsTable)
    .where(
      and(
        eq(donationsTable.donationSource, `Christmas ${CHRISTMAS.year}`),
        eq(donationsTable.paymentStatus, 'Succeeded'),
        isNotNull(donationsTable.donorEmailAtDonation)
      )
    );
  return new Set(rows.map(r => r.e));
}

async function emailsThatSentCards(emails: string[]): Promise<Set<string>> {
  if (!emails.length) return new Set();
  const rows = await db
    .select({ e: sql<string>`lower(${kidMessagesTable.sponsorEmail})` })
    .from(kidMessagesTable)
    .where(
      and(
        eq(kidMessagesTable.kind, 'christmas_card'),
        ne(kidMessagesTable.status, 'declined'),
        gte(kidMessagesTable.createdAt, new Date(`${CHRISTMAS.year}-01-01T00:00:00Z`))
      )
    );
  return new Set(rows.map(r => r.e));
}

async function emailsThatReported(emails: string[]): Promise<Set<string>> {
  if (!emails.length) return new Set();
  const rows = await db
    .select({ e: sql<string>`lower(${auditLogTable.actorId})` })
    .from(auditLogTable)
    .where(eq(auditLogTable.tableName, NUMBER_REPORT_TABLE));
  return new Set(rows.map(r => r.e));
}

export function inWave(r: HolderRecipient, wave: ChristmasWave): boolean {
  if (wave === 'first') return true;
  if (wave === 'reminder') return !r.gave && !r.sentCard;
  return !r.gave;
}

// ─── The email ──────────────────────────────────────────────────

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function kidName(k: HolderKid): string {
  return k.firstName || `#${k.number}`;
}

function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}&rsquo;` : `${name}&rsquo;s`;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] || '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function kidLink(k: HolderKid, signIn: boolean): string {
  if (signIn && k.sponsorCode) {
    const t = makeRecoveryToken(k.sponsorCode, k.number, SIGN_IN_TTL_SECONDS);
    return `${SITE_URL}/api/sponsor/recover/callback?t=${encodeURIComponent(t)}`;
  }
  // The email already named the kid, so the page skips Hold to Meet
  // (Kevin, 2026-12-04). Signed-in holders skip it anyway.
  return `${SITE_URL}/children/${k.number}?met=1`;
}

// The look matches the Christmas card on the kid page (Kevin,
// 2026-12-04: "make it look and feel more christmas-y"): a dark panel
// (#1a1208) with a string of colored lights across the top, the gold
// label and button, then the letter on white below it. The lights are
// a PNG drawn from ChristmasLights.tsx's own curve and colors, since
// email can't run that CSS. Every image is on Supabase Storage, where
// the kid photos live: Gmail's image proxy never showed a beanumber.org
// image in the test send (the site's bot protection turns it away).
const ASSETS =
  'https://ttsnwphctjcbtiyijmdf.supabase.co/storage/v1/object/public/children-photos/newsletter-body/christmas-2026';
const LIGHTS_URL = `${ASSETS}/1796395487505-string-lights.png`;
// The /christmas hero, four kids in their sandals and flip-flops (Kevin
// picked it 2026-12-04). 1120px JPEG, 103 KB; JPEG because desktop
// Outlook shows neither WebP nor AVIF.
const CAMPUS_PHOTO_URL = `${ASSETS}/1796395369232-kids-in-sandals.jpg`;

const DARK = '#1a1208';
const GOLD = '#D4A843';

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin: 24px 0 0 0;"><tr><td bgcolor="${GOLD}" style="background: ${GOLD};"><a href="${esc(href)}" style="display: inline-block; color: #0d0d0d; font-weight: bold; text-transform: uppercase; letter-spacing: 0.06em; padding: 14px 26px; text-decoration: none; font-size: 13px; font-family: Georgia, serif;">${label}</a></td></tr></table>`;
}

function kidPhoto(k: HolderKid): string {
  if (!k.photoUrl) return '';
  return `<img src="${esc(k.photoUrl)}" alt="${esc(kidName(k))}" width="150" height="150" style="display:block;width:150px;height:150px;object-fit:cover;border-radius:6px;border:3px solid ${GOLD};margin:0 0 22px 0;">`;
}

function campusPhoto(): string {
  return `<img src="${CAMPUS_PHOTO_URL}" alt="Four kids from the campus standing arm in arm" width="496" style="display:block;width:100%;max-width:496px;height:auto;border-radius:4px;margin:0 0 22px 0;">`;
}

function wrap(header: string, body: string, unsubscribeUrl: string): string {
  return `<!DOCTYPE html>
<html>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
  <body style="margin: 0; padding: 0; background: #f3ede4;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3ede4" style="background: #f3ede4;">
      <tr><td align="center" style="padding: 24px 10px;">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width: 100%; max-width: 560px;">
          <tr><td bgcolor="${DARK}" style="background: ${DARK}; padding: 0; line-height: 0;">
            <img src="${LIGHTS_URL}" alt="" width="560" style="display: block; width: 100%; max-width: 560px; height: auto;">
          </td></tr>
          <tr><td bgcolor="${DARK}" style="background: ${DARK}; padding: 10px 32px 34px 32px; font-family: Georgia, 'Times New Roman', serif; color: #ffffff;">
            ${header}
          </td></tr>
          <tr><td bgcolor="#ffffff" style="background: #ffffff; padding: 30px 32px 26px 32px; font-family: Georgia, 'Times New Roman', serif; font-size: 16px; line-height: 1.7; color: #333333;">
            ${body}
          </td></tr>
          <tr><td style="padding: 18px 32px; font-family: Georgia, serif; font-size: 12px; line-height: 1.5; color: #8a8072;">
            Be A Number, International<br>
            <a href="${SITE_URL}" style="color: #8a8072;">beanumber.org</a> &nbsp;&middot;&nbsp;
            <a href="mailto:Kevin@beanumber.org" style="color: #8a8072;">Kevin@beanumber.org</a><br>
            <a href="${esc(unsubscribeUrl)}" style="color: #8a8072;">Unsubscribe</a>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

export interface RenderOptions {
  /** One-tap sign-in links. Off for test copies sent to Kevin, so a
   *  test click never signs him in as someone else. */
  signIn: boolean;
  /** Who the "not my number" link reports as. Test copies use the
   *  test inbox so a test click never files a report for someone. */
  numberCheckEmail: string;
  /** Whose unsubscribe link the footer carries: the recipient's own
   *  address, so a click takes that person off the later waves. */
  unsubscribeEmail: string;
}

export function renderChristmasEmail(
  r: HolderRecipient,
  wave: ChristmasWave,
  opts: RenderOptions
): { subject: string; html: string } {
  // Every number we hold for them goes in the number check, but only
  // numbers that resolve to a kid get a link and a card line: a number
  // past every batch (old order numbers like #513) has no page.
  const held = r.kids.filter(k => k.holds);
  const kids = r.kids.filter(k => k.firstName);
  const one = kids.length === 1 ? kids[0] : null;
  const names = kids.map(kidName);
  const closes = christmasClosesLabel();
  const hello = r.firstName ? `Hey ${esc(r.firstName)},` : 'Hey,';

  // Subject
  let subject: string;
  if (wave === 'first') {
    // "#N" only for a number on their shirt: a kid they sponsor without
    // the shirt shows under the roster number, which is someone else's.
    subject = one
      ? `Christmas for ${kidName(one)}${one.holds ? ` (#${one.number})` : ''}`
      : kids.length === 2
        ? `Christmas for ${names[0]} and ${names[1]}`
        : kids.length > 2
          ? `Christmas for your ${kids.length} kids at the campus`
          : 'Christmas at the campus, and one question';
  } else if (wave === 'reminder') {
    subject = one
      ? `There’s still time for ${kidName(one)}’s Christmas`
      : 'There’s still time for Christmas at the campus';
  } else {
    subject = `Christmas giving closes ${closes}`;
  }

  // ── The dark Christmas panel ──
  const label = `<p style="margin: 0 0 18px 0; font-size: 11px; font-weight: bold; letter-spacing: 0.22em; text-transform: uppercase; color: ${GOLD};">Christmas at the campus</p>`;

  const headline = r.gave
    ? 'Thank you for Christmas at the campus.'
    : one
      ? `$${CHRISTMAS.perKidCost} buys ${esc(kidName(one))} a Christmas present.`
      : `$${CHRISTMAS.perKidCost} buys a kid at the campus a Christmas present.`;

  const deadline =
    wave === 'last' && !r.gave
      ? `Christmas giving closes ${esc(closes)}. `
      : wave === 'reminder' && !r.gave
        ? `Open until ${esc(closes)}. `
        : '';
  const sub = r.gave
    ? 'Every kid at the campus gets a new set of clothes and a pair of shoes this year, and you helped buy them.'
    : `${deadline}A new set of clothes and a pair of shoes. Every kid at the campus gets the same present, paid for from one fund.`;

  let headerButton = '';
  if (one) {
    headerButton = button(
      kidLink(one, opts.signIn),
      r.gave
        ? `Send ${esc(kidName(one))} a Christmas card`
        : `Go to ${possessive(esc(kidName(one)))} page`
    );
  } else if (!r.gave) {
    // Several kids, or none on file: straight to the fund.
    headerButton = button(`${SITE_URL}/christmas`, 'Give a Christmas present');
  }

  const header = `
    ${label}
    ${one ? kidPhoto(one) : campusPhoto()}
    <h1 style="margin: 0 0 12px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 28px; line-height: 1.25; font-weight: normal; color: #ffffff;">${headline}</h1>
    <p style="margin: 0; font-size: 16px; line-height: 1.6; color: #e8dccb;">${sub}</p>
    ${headerButton}
  `;

  // ── The letter ──
  const cardLine = one
    ? `<p style="margin: 0 0 16px 0;">${r.gave ? 'One more thing you can do: ' : 'You can also '}send ${esc(kidName(one))} a Christmas card. Type it on ${possessive(esc(kidName(one)))} page or upload a photo of a card you made, and ${esc(kidName(one))} writes back by hand.</p>`
    : kids.length > 1
      ? `<p style="margin: 0 0 16px 0;">${r.gave ? 'One more thing you can do: ' : 'You can also '}send ${esc(joinNames(names))} a Christmas card. Type it on their page or upload a photo of a card you made, and they write back by hand.</p>`
      : '';

  let kidRows = '';
  if (kids.length > 1) {
    kidRows = kids
      .map(k => {
        const img = k.photoUrl
          ? `<td width="66" style="padding: 0 14px 0 0; vertical-align: middle;"><img src="${esc(k.photoUrl)}" alt="${esc(kidName(k))}" width="56" height="56" style="display:block;width:56px;height:56px;object-fit:cover;border-radius:6px;border:2px solid ${GOLD};"></td>`
          : '';
        return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin: 0 0 12px 0;"><tr>${img}<td style="vertical-align: middle;"><a href="${esc(kidLink(k, opts.signIn))}" style="color: #0d0d0d; font-weight: bold;">Go to ${possessive(esc(kidName(k)))} page</a>${k.holds ? `<br><span style="font-size: 13px; color: #777;">#${k.number}</span>` : ''}</td></tr></table>`;
      })
      .join('');
    kidRows = `<div style="margin: 20px 0 8px 0;">${kidRows}</div>`;
  }

  const checkUrl = `${SITE_URL}/number-check?t=${encodeURIComponent(
    makeNumberCheckToken(opts.numberCheckEmail)
  )}`;
  let check = '';
  // A buyer whose every shirt was claimed by someone else gave them all
  // away. They still get the box (one might be theirs after all), but it
  // says the gifts landed instead of "we don't have your number".
  const gaveAllAway = held.length === 0 && r.passedOn > 0;
  if (!r.reportedNumber) {
    const heldList = joinNames(held.map(k => `#${k.number}`));
    const linkStyle = 'color: #0d0d0d; font-weight: bold;';
    const text = gaveAllAway
      ? `${
          r.passedOn > 1
            ? `The shirts you bought went out as gifts, and the people who have them have already met their kids. If you kept one for yourself, <a href="${esc(checkUrl)}" style="${linkStyle}">tell us its number</a> or reply to this email.`
            : `Someone else has already met the kid behind the shirt you bought, so it looks like it went out as a gift. If that shirt is with you, <a href="${esc(checkUrl)}" style="${linkStyle}">tell us its number</a> or reply to this email.`
        }`
      : held.length
      ? `We moved to a new system this year and want to make sure our records are right. We have you down for <strong>${heldList}</strong>. ${
          held.length > 1
            ? `If those aren&rsquo;t the numbers on your shirts, <a href="${esc(checkUrl)}" style="${linkStyle}">tell us the right ones</a>`
            : `If that&rsquo;s not the number on your shirt, <a href="${esc(checkUrl)}" style="${linkStyle}">tell us the right one</a>`
        } or reply to this email.${
          // Several shirts are often presents (Kevin, 2026-12-04). The
          // shirt is the key: whoever has it claims the kid themselves.
          held.length > 1
            ? ' Gave some of these shirts as gifts? Whoever has the shirt can type its number at beanumber.org and meet their kid.'
            : ''
        }`
      : `We moved to a new system this year and don&rsquo;t have the number on your shirt in our records. <a href="${esc(checkUrl)}" style="${linkStyle}">Tell us your number</a> or reply to this email with it, and we&rsquo;ll connect you to your kid&rsquo;s page.`;
    check = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 22px 0;"><tr><td bgcolor="#FFF8F0" style="background: #FFF8F0; border: 1px solid #e8e0d4; border-left: 3px solid ${GOLD}; padding: 16px 18px; font-size: 15px; line-height: 1.6;">${wave === 'first' ? '<strong>One quick check.</strong> ' : ''}${text}</td></tr></table>`;
  }

  const body = `
    <p style="margin: 0 0 16px 0;">${hello}</p>
    ${cardLine}
    ${kidRows}
    ${check}
    <p style="margin: 22px 0 0 0;">Merry Christmas,<br>Kevin</p>
  `;

  return {
    subject,
    html: wrap(header, body, buildUnsubscribeUrl(opts.unsubscribeEmail, SITE_URL)),
  };
}

// ─── Sending ────────────────────────────────────────────────────

export interface ChristmasSendResult {
  wave: ChristmasWave;
  mode: 'dry' | 'test' | 'send' | 'preview';
  total: number;
  inWave: number;
  alreadySent: number;
  sent: number;
  failed: Array<{ email: string; error: string }>;
  remaining: number;
  /** In this wave but skipped because they clicked unsubscribe. */
  unsubscribed: number;
  /** Preview only: one person's email as it would go out. */
  rendered?: {
    email: string;
    inWave: boolean;
    kids: HolderKid[];
    subject: string;
    html: string;
  };
  counts: {
    oneKid: number;
    severalKids: number;
    noNumber: number;
    gave: number;
    sentCard: number;
    oneTap: number;
  };
  /** Dry runs only: who would get it and with which numbers. */
  preview?: Array<{ email: string; held: number[]; sponsorOnly: number[]; passedOn: number; gave: boolean }>;
  testsSent?: string[];
}

export async function sendChristmasHolderEmails(opts: {
  mode: 'dry' | 'test' | 'send' | 'preview';
  wave: ChristmasWave;
  testTo?: string;
  /** Preview only: whose email to render. */
  previewEmail?: string;
  /** Stop starting new sends after this many ms; call again for the rest. */
  budgetMs?: number;
}): Promise<ChristmasSendResult> {
  const { mode, wave } = opts;
  if (mode === 'send' && !christmasIsOpen()) {
    throw new Error('Christmas giving is closed; nothing to send.');
  }
  const all = await buildChristmasRecipients();

  if (mode === 'preview') {
    // Exactly what one person would get, for Kevin to read before a
    // send. Links sign no one in; the number check reports as them, so
    // the admin can open it and see their page (opening writes nothing).
    const who = (opts.previewEmail || '').trim().toLowerCase();
    const r = all.find(x => x.email === who);
    const result: ChristmasSendResult = {
      wave,
      mode,
      total: all.length,
      inWave: 0,
      alreadySent: 0,
      sent: 0,
      failed: [],
      remaining: 0,
      unsubscribed: 0,
      counts: { oneKid: 0, severalKids: 0, noNumber: 0, gave: 0, sentCard: 0, oneTap: 0 },
    };
    if (r) {
      result.rendered = {
        email: r.email,
        inWave: inWave(r, wave),
        kids: r.kids,
        ...renderChristmasEmail(r, wave, {
          signIn: false,
          numberCheckEmail: r.email,
          unsubscribeEmail: r.email,
        }),
      };
    }
    return result;
  }

  // Anyone who clicked unsubscribe (on any of our emails) is off every
  // wave from then on.
  const unsubscribed = await emailsThatUnsubscribed();
  const inThisWave = all.filter(r => inWave(r, wave));
  const audience = inThisWave.filter(r => !unsubscribed.has(r.email));

  const sentRows = await db
    .select({ e: sql<string>`lower(${communicationsTable.recipientEmail})` })
    .from(communicationsTable)
    .where(
      and(
        eq(communicationsTable.emailType, waveEmailType(wave)),
        eq(communicationsTable.status, 'Sent')
      )
    );
  const alreadySent = new Set(sentRows.map(r => r.e));
  const todo = audience.filter(r => !alreadySent.has(r.email));

  const result: ChristmasSendResult = {
    wave,
    mode,
    total: all.length,
    inWave: audience.length,
    alreadySent: audience.length - todo.length,
    sent: 0,
    failed: [],
    remaining: todo.length,
    unsubscribed: inThisWave.length - audience.length,
    counts: {
      oneKid: audience.filter(r => r.kids.length === 1).length,
      severalKids: audience.filter(r => r.kids.length > 1).length,
      noNumber: audience.filter(r => r.kids.length === 0).length,
      gave: audience.filter(r => r.gave).length,
      sentCard: audience.filter(r => r.sentCard).length,
      oneTap: audience.filter(r => r.kids.some(k => k.sponsorCode)).length,
    },
  };

  if (mode === 'dry') {
    result.preview = audience.map(r => ({
      email: r.email,
      held: r.kids.filter(k => k.holds).map(k => k.number),
      sponsorOnly: r.kids.filter(k => !k.holds).map(k => k.number),
      passedOn: r.passedOn,
      gave: r.gave,
    }));
    return result;
  }

  if (mode === 'test') {
    const to = (opts.testTo || 'Kevin@beanumber.org').trim();
    // One copy of each kind of email, rendered from a real person's
    // record, with links that sign no one in and report as the test
    // inbox.
    const picks: Array<[string, HolderRecipient | undefined]> = [
      ['one kid', all.find(r => r.kids.length === 1 && r.kids[0].photoUrl && !r.gave)],
      ['several kids', all.find(r => r.kids.filter(k => k.firstName).length > 1 && !r.gave)],
      ['already gave', all.find(r => r.gave && r.kids.length > 0)],
      ['no number on file', all.find(r => r.kids.length === 0)],
    ];
    result.testsSent = [];
    for (const [label, r] of picks) {
      if (!r) continue;
      const { subject, html } = renderChristmasEmail(r, wave, {
        signIn: false,
        numberCheckEmail: to,
        unsubscribeEmail: to,
      });
      const res = await sendEmail({
        to: { email: to, name: 'Kevin' },
        subject: `[TEST, ${label}] ${subject}`,
        html,
      });
      if (res.success) result.testsSent.push(label);
      else result.failed.push({ email: to, error: `${label}: ${res.error || 'send failed'}` });
    }
    return result;
  }

  // The real send.
  const started = Date.now();
  const budget = opts.budgetMs ?? 240_000;
  const today = new Date().toISOString().slice(0, 10);
  let sentElsewhere = 0;
  for (const r of todo) {
    if (Date.now() - started > budget) break;
    // Read fresh: a second call running at the same time (a double
    // click, a retry) may have sent this one since the list was built.
    const [dupe] = await db
      .select({ id: communicationsTable.id })
      .from(communicationsTable)
      .where(
        and(
          sql`lower(${communicationsTable.recipientEmail}) = ${r.email}`,
          eq(communicationsTable.emailType, waveEmailType(wave)),
          eq(communicationsTable.status, 'Sent')
        )
      )
      .limit(1);
    if (dupe) {
      result.alreadySent += 1;
      sentElsewhere += 1;
      continue;
    }
    const { subject, html } = renderChristmasEmail(r, wave, {
      signIn: true,
      numberCheckEmail: r.email,
      unsubscribeEmail: r.email,
    });
    let ok = false;
    let error = '';
    try {
      const res = await sendEmail({
        to: { email: r.email, name: r.firstName || r.email },
        subject,
        html,
        // RFC 8058 one-click: Gmail and Outlook show their own
        // Unsubscribe button and POST here; /api/unsubscribe records it.
        headers: {
          // The web address only: a mailto: beside it lands in Kevin's
          // inbox and records nothing, so the next wave would still go.
          'List-Unsubscribe': `<${buildUnsubscribeUrl(r.email, SITE_URL)}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      });
      ok = res.success;
      if (!ok) error = res.error || 'send failed';
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    await db
      .insert(communicationsTable)
      .values({
        subject,
        sendDate: today,
        status: ok ? 'Sent' : 'Failed',
        recipientEmail: r.email,
        emailType: waveEmailType(wave),
      })
      .catch(err => {
        logger.warn('[christmas-email] could not record send', {
          email: r.email,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    if (ok) result.sent += 1;
    else result.failed.push({ email: r.email, error });
    await new Promise(res => setTimeout(res, 50));
  }
  result.remaining = todo.length - result.sent - result.failed.length - sentElsewhere;
  logger.info('[christmas-email] send finished', {
    wave,
    sent: result.sent,
    failed: result.failed.length,
    remaining: result.remaining,
  });
  return result;
}
