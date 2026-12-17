/**
 * Who used to give and has stopped (2026-12-17).
 *
 * Pure rules, no database, so they can be tested. `past-donors-data.ts`
 * feeds it.
 *
 * One person can have two donor rows under two emails (old Donorbox
 * gifts under one, a shirt bought this year under another). Rows are
 * joined by email, by first + last name, or by a sponsorship that
 * carries one row's email and the other's name, before anything is judged,
 * so nobody who gave last month is listed as gone.
 *
 * Somebody is on the list when they have no active monthly sponsorship
 * and one of these is true:
 *   - monthly:  their $25 a month was cancelled and they haven't given since
 *   - regular:  they gave six times or more, nothing in six months
 *   - year:     no gift in twelve months
 *
 * Two marks, kept in `donors.donor_status`, take a person off by hand.
 * A mark stays until Kevin undoes it at the bottom of the page. Nothing
 * else in the code writes these two values.
 */

/** Gives monthly somewhere this site can't see (Donorbox, checks). */
export const GIVES_ELSEWHERE = 'Gives monthly elsewhere';
/** Kevin has decided not to reach out. */
export const NOT_REACHING_OUT = 'Not reaching out';
/** What "put back on the list" sets. */
export const BACK_ON_LIST = 'Lapsed';

export type StoppedReason = 'monthly' | 'regular' | 'year';

export interface PastDonorInput {
  id: string;
  name: string | null;
  email: string | null;
  status: string | null;
  lifetimeGiving: number;
  lastGift: string | null;
  giftCount: number;
}

export interface PastSponsorshipInput {
  email: string | null;
  name: string | null;
  status: string | null;
  monthlyAmount: number;
  /** When the row last changed; for a cancelled row, about when it ended. */
  changedOn: string | null;
}

export interface ContactInput {
  donorId: string | null;
  email: string | null;
  at: string;
  /** The logged line, as the donor page saves it: "[outbound] Subject — note". */
  logged: string;
}

export interface PastDonor {
  /** The donor row to open: the one with the latest gift. */
  id: string;
  /** Every donor row for this person. Marks are saved on all of them. */
  ids: string[];
  name: string;
  email: string | null;
  reason: StoppedReason;
  lifetimeGiving: number;
  giftCount: number;
  lastGift: string;
  lastContact: { at: string; line: string } | null;
}

export interface PastDonorList {
  stopped: PastDonor[];
  elsewhere: PastDonor[];
  notReachingOut: PastDonor[];
}

const REGULAR_GIFTS = 6;

function emailKey(email: string | null): string | null {
  const e = (email ?? '').trim().toLowerCase();
  return e || null;
}

/** "Dana E. Fielding" and "dana fielding" are one person. One-word and placeholder names match nobody. */
export function nameKey(name: string | null): string | null {
  const words = (name ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\s'-]/gu, ' ')
    .split(/\s+/)
    .filter(w => w && !['md', 'dr', 'mr', 'mrs', 'ms', 'jr', 'sr', 'ii', 'iii'].includes(w));
  if (words.length < 2 || words.includes('anonymous') || words.includes('unknown')) return null;
  return `${words[0]} ${words[words.length - 1]}`;
}

/** The day `months` before `today`, both YYYY-MM-DD. */
export function monthsBefore(today: string, months: number): string {
  const [y, m, d] = today.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 - months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/**
 * Gifts from before the donations table, read from the line the
 * Donorbox import left in the notes ("21 donations totaling ...",
 * "Plus 33 earlier Donorbox gifts totaling ...").
 */
export function importedGiftCount(notes: string | null): number {
  const m = /(\d+)\s+(?:earlier\s+Donorbox\s+gifts?|donations?)\s+totaling/i.exec(notes ?? '');
  return m ? Number(m[1]) : 0;
}

export function findPastDonors(
  donors: PastDonorInput[],
  sponsorships: PastSponsorshipInput[],
  contacts: ContactInput[],
  today: string
): PastDonorList {
  // Join rows that share an email or a name. A sponsorship carries both,
  // so it also joins a donor row found by its email to one found by its name.
  const groupOf = new Map<string, number>();
  const groups: PastDonorInput[][] = [];
  const join = (keys: string[]): number | undefined => {
    const found = [...new Set(keys.map(k => groupOf.get(k)).filter((g): g is number => g !== undefined))];
    const [target, ...others] = found;
    for (const other of others) {
      groups[target].push(...groups[other]);
      groups[other] = [];
      for (const [k, g] of groupOf) if (g === other) groupOf.set(k, target);
    }
    return target;
  };
  for (const donor of donors) {
    const keys = keysFor(donor.email, donor.name);
    const target = join(keys) ?? groups.push([]) - 1;
    groups[target].push(donor);
    for (const k of keys) groupOf.set(k, target);
  }
  for (const s of sponsorships) join(keysFor(s.email, s.name));

  const sponsorshipsOf = new Map<number, PastSponsorshipInput[]>();
  for (const s of sponsorships) {
    const group = keysFor(s.email, s.name).map(k => groupOf.get(k)).find(g => g !== undefined);
    if (group === undefined) continue;
    sponsorshipsOf.set(group, [...(sponsorshipsOf.get(group) ?? []), s]);
  }

  const sixMonths = monthsBefore(today, 6);
  const twelveMonths = monthsBefore(today, 12);
  const out: PastDonorList = { stopped: [], elsewhere: [], notReachingOut: [] };

  groups.forEach((rows, index) => {
    const given = rows.filter(r => r.lastGift);
    if (given.length === 0) return; // Never gave: not a past donor.

    const theirs = sponsorshipsOf.get(index) ?? [];
    const isStatus = (s: PastSponsorshipInput, want: string) => (s.status ?? '').toLowerCase() === want;
    if (theirs.some(s => isStatus(s, 'active') && s.monthlyAmount > 0)) return;

    given.sort((a, b) => b.lastGift!.localeCompare(a.lastGift!));
    const lastGift = given[0].lastGift!;
    const giftCount = rows.reduce((n, r) => n + r.giftCount, 0);
    const endedMonthly = theirs.some(
      s => isStatus(s, 'cancelled') && s.monthlyAmount > 0 && (!s.changedOn || lastGift <= s.changedOn)
    );

    const marks = new Set(rows.map(r => r.status));
    const reason: StoppedReason | null = endedMonthly
      ? 'monthly'
      : giftCount >= REGULAR_GIFTS && lastGift < sixMonths
        ? 'regular'
        : lastGift < twelveMonths
          ? 'year'
          : null;

    const ids = rows.map(r => r.id);
    const emails = new Set(rows.map(r => emailKey(r.email)));
    const contact = contacts
      .filter(c => (c.donorId && ids.includes(c.donorId)) || (c.email && emails.has(emailKey(c.email))))
      .sort((a, b) => b.at.localeCompare(a.at))[0];

    const person: PastDonor = {
      id: given[0].id,
      ids,
      name: given[0].name?.trim() || given[0].email || 'No name',
      email: given[0].email,
      reason: reason ?? 'year',
      lifetimeGiving: Math.round(rows.reduce((n, r) => n + r.lifetimeGiving * 100, 0)) / 100,
      giftCount,
      lastGift,
      lastContact: contact ? { at: contact.at, line: contactLine(contact.logged) } : null,
    };

    // A mark is listed even when no rule applies yet, so it can be undone.
    if (marks.has(NOT_REACHING_OUT)) out.notReachingOut.push(person);
    else if (marks.has(GIVES_ELSEWHERE)) out.elsewhere.push(person);
    else if (reason) out.stopped.push(person);
  });

  const byGiving = (a: PastDonor, b: PastDonor) => b.lifetimeGiving - a.lifetimeGiving;
  out.stopped.sort(byGiving);
  out.elsewhere.sort(byGiving);
  out.notReachingOut.sort(byGiving);
  return out;
}

/** "You reached out" or "You heard from them", with the subject when there is one. */
export function contactLine(logged: string): string {
  const inbound = /^\[inbound\]/.test(logged);
  const subject = logged.replace(/^\[(outbound|inbound)\]\s*/, '').split(' — ')[0].trim();
  const who = inbound ? 'You heard from them' : 'You reached out';
  if (!subject || subject === 'Reached out' || subject === 'Heard from them') return who;
  return `${who}: ${subject.length > 100 ? `${subject.slice(0, 100)}...` : subject}`;
}

function keysFor(email: string | null, name: string | null): string[] {
  const e = emailKey(email);
  const n = nameKey(name);
  return [...(e ? [`e:${e}`] : []), ...(n ? [`n:${n}`] : [])];
}
