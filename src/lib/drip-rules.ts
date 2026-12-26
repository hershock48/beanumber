/**
 * Who gets which follow-up email.
 *
 * The site used to pick a person's email series from the last thing
 * they did (bought, signed in, had an order ship) and never looked at
 * who they already were. A sponsor who signed in was put into the
 * shirt-buyer emails and asked to sponsor, and some signed up twice.
 *
 * Two questions, both answered from what is true about the person on
 * the day (DripFacts, read by drip-facts.ts):
 *   mayEnter   asked at every door that starts a series
 *   fitsToday  asked by the daily sender before each email
 *
 * The rule under both: never ask someone for what they already do,
 * and never ask twice.
 *
 * No database and no clock in here, so every case is a plain test
 * (tests/drip-rules.test.ts).
 */

export type DripFacts = {
  /** A monthly gift is running: a sponsorship or a monthly donation. */
  paysMonthly: boolean;
  /** A monthly gift ended and none is running now. */
  endedMonthly: boolean;
  /** An order for a piece is on file under their email. */
  hasOrder: boolean;
  /** They hold a Number. */
  holdsNumber: boolean;
  /** The series they are in now, with a next email scheduled. */
  running: string | null;
  /** Emails of ours already sent to them, as emailKey() values. */
  sent: string[];
  /** Signing in already started the sponsor emails for them once. */
  signInAsked: boolean;
};

export const NO_FACTS: DripFacts = {
  paysMonthly: false,
  endedMonthly: false,
  hasOrder: false,
  holdsNumber: false,
  running: null,
  sent: [],
  signInAsked: false,
};

/** What starts a series. */
export type Door =
  | 'checkout' // a shirt order
  | 'shipped' // an order shipping for someone with no series
  | 'signin' // signing in with a Number
  | 'donation' // a one-time gift
  | 'monthly'; // a monthly gift starting

export type Verdict = { ok: boolean; why: string };
const yes: Verdict = { ok: true, why: '' };
const no = (why: string): Verdict => ({ ok: false, why });

export const isShirtSeries = (series: string) =>
  series === 'shirt_nurture' || series === 'shirt_nurture_inperson';
export const isSponsorSeries = (series: string) =>
  series === 'shirt_sponsor' || series === 'sponsor_onboard';

/** The booth series sends the same asks as the mailed one, so they share a key. */
export function emailKey(series: string, stage: number): string {
  return `${isShirtSeries(series) ? 'shirt_nurture' : series}:${stage}`;
}

const wasSent = (facts: DripFacts, series: string, stage: number) =>
  facts.sent.includes(emailKey(series, stage));

const hasShirt = (facts: DripFacts) => facts.hasOrder || facts.holdsNumber;

/**
 * May this person be put into this series?
 *
 * Sponsor series follow a monthly gift that started a moment ago, so
 * they are always let in. The checks are on the series that ask for
 * something.
 */
export function mayEnter(series: string, facts: DripFacts, door: Door): Verdict {
  if (isShirtSeries(series)) {
    // Its last two emails ask the reader to sponsor.
    if (facts.paysMonthly) return no('pays monthly');
    if (door === 'signin') {
      // Signing in starts at the sponsor emails. Those go to someone
      // who has never had them: a shirt from stock, a gift, the booth.
      if (facts.endedMonthly) return no('monthly ended');
      if (facts.hasOrder) return no('had these emails with their order');
      if (facts.signInAsked || wasSent(facts, series, 2) || wasSent(facts, series, 3)) {
        return no('already asked');
      }
    }
    return yes;
  }
  if (series === 'donor_convert') {
    if (facts.paysMonthly) return no('pays monthly');
    // A gift does not pull someone out of the series they are in.
    if (facts.running) return no(`already in ${facts.running}`);
    return yes;
  }
  return yes;
}

/**
 * Does today's email still fit this person? When it does not, the
 * series ends for them: the emails after it lean on the one skipped.
 */
export function fitsToday(series: string, stage: number, facts: DripFacts): Verdict {
  if (isShirtSeries(series)) {
    if (facts.paysMonthly) return no('pays monthly');
    if (stage >= 2) {
      // Emails 3 and 4 ask the reader to sponsor.
      if (facts.endedMonthly) return no('monthly ended');
      if (wasSent(facts, series, stage)) return no('already sent');
    }
    return yes;
  }
  if (isSponsorSeries(series)) {
    // "Your $25 this month went toward" is wrong once it stopped.
    if (facts.endedMonthly) return no('monthly ended');
    return yes;
  }
  if (series === 'donor_convert') {
    if (facts.paysMonthly) return no('pays monthly');
    if (stage >= 1) {
      // Emails 2 and 3 say "get a shirt" and "sponsor a kid".
      if (hasShirt(facts)) return no('has a shirt');
      if (facts.endedMonthly) return no('monthly ended');
      if (wasSent(facts, series, stage)) return no('already sent');
    }
    return yes;
  }
  if (series === 'monthly_donor') {
    if (facts.endedMonthly) return no('monthly ended');
    if (stage >= 1) {
      // Emails 2 and 3 point to the shirts.
      if (hasShirt(facts)) return no('has a shirt');
      if (wasSent(facts, series, stage)) return no('already sent');
    }
    return yes;
  }
  return yes;
}

// ── The record of what was sent ─────────────────────────────────────
// Each email the daily sender sends is written to `communications`
// with a type that names the series and the email, so the rules above
// can tell what a person already got.

const LOG_PREFIX = 'Drip';

/** "Drip · shirt_nurture · 3 of 4" for the third email of four. */
export function dripLogType(series: string, stage: number, of: number): string {
  return `${LOG_PREFIX} · ${series} · ${stage + 1} of ${of}`;
}

/** The emailKey() a logged type stands for; null for any other type. */
export function sentKeyFromLogType(type: string | null | undefined): string | null {
  const m = /^Drip · ([a-z_]+) · (\d+) of \d+$/.exec(type || '');
  return m ? emailKey(m[1], Number(m[2]) - 1) : null;
}

/** One row of the lookup in drip-facts.ts. */
export type FactsRow = {
  sub_active?: boolean | null;
  sub_ended?: boolean | null;
  spons_active?: boolean | null;
  spons_cancelled?: boolean | null;
  has_order?: boolean | null;
  holds_number?: boolean | null;
  signin_asked?: boolean | null;
  running?: string | null;
  /** Logged types joined with "|". */
  sent_types?: string | null;
};

export function factsFromRow(row: FactsRow | null | undefined): DripFacts {
  if (!row) return { ...NO_FACTS };
  // A sponsorship row marked Active is the site's own word that the
  // person pays, and covers the sponsors who pay outside Stripe. A
  // Stripe row left at past_due is one Stripe gave up on: every one on
  // file belongs to a sponsorship that ended.
  const paysMonthly = Boolean(row.sub_active || row.spons_active);
  const sent = (row.sent_types || '')
    .split('|')
    .map(sentKeyFromLogType)
    .filter((k): k is string => k !== null);
  return {
    paysMonthly,
    endedMonthly: !paysMonthly && Boolean(row.sub_ended || row.spons_cancelled),
    hasOrder: Boolean(row.has_order),
    holdsNumber: Boolean(row.holds_number),
    running: row.running || null,
    sent: Array.from(new Set(sent)),
    signInAsked: Boolean(row.signin_asked),
  };
}
