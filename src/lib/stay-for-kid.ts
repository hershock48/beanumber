/**
 * The Stay rule (src/lib/stay-for-number.ts), asked about a KID.
 *
 * The rule answers by number: this person holds #N, and a Stay that
 * came with that shirt pays for it. A kid has more than one page. Past
 * the roster, several shirt numbers point at the same kid, and the kid
 * also has a roster page and a /meet page. Someone who holds one of
 * those later numbers and pays through a Stay has to read as the
 * sponsor on every one of those pages, or one of them asks for $25 a
 * month a second time.
 *
 * Everything here reads. No row is changed and no kid is assigned.
 */
import { getOwnSponsorshipRows } from '@/lib/db/queries';
import { resolveShirtNumberForClaim } from '@/lib/claim-resolve';
import { numbersCoveredByStay, type OwnSponsorshipRow } from '@/lib/stay-for-number';

export interface StayForKid {
  stay: OwnSponsorshipRow;
  /** The number this person holds that the Stay pays for. */
  shirtNumber: number;
}

export interface KidPage {
  /** The id of the kid's own children row. Leave out where the page
   *  has no such row (a cycle number page is matched by its number). */
  recordId?: string | null;
  /** The number of the page being looked at, when it has one. */
  shirtNumber?: number | null;
}

/** The children row id of the kid behind a number, or null. */
export type KidOfNumber = (shirtNumber: number) => Promise<string | null>;

const kidOfNumber: KidOfNumber = async shirtNumber => {
  const identity = await resolveShirtNumberForClaim(shirtNumber);
  return identity?.canonicalRow.id ?? null;
};

async function kidBehind(shirtNumber: number, lookUp: KidOfNumber): Promise<string | null> {
  try {
    return await lookUp(shirtNumber);
  } catch {
    return null;
  }
}

/**
 * Past the roster, a claim writes the number on the row and no kid
 * id. A monthly started from that kid's page carries the kid id and no
 * number. The rule matches a number to its own monthly by number or by
 * kid id, so it could not tell those two rows are about the same kid,
 * and read a spare Stay as paying for a number that already had a
 * monthly. The kid id is filled in here from the number, in memory.
 * Nothing is saved, and a row whose number cannot be looked up is left
 * as it is.
 */
export async function withKidOfNumber(
  rows: OwnSponsorshipRow[],
  lookUp: KidOfNumber = kidOfNumber
): Promise<OwnSponsorshipRow[]> {
  const known = new Map<number, string | null>();
  const out: OwnSponsorshipRow[] = [];
  for (const row of rows) {
    const n = row.claimedShirtNumber;
    if (row.childId || typeof n !== 'number' || !Number.isInteger(n) || n <= 0) {
      out.push(row);
      continue;
    }
    if (!known.has(n)) known.set(n, await kidBehind(n, lookUp));
    const kid = known.get(n);
    out.push(kid ? { ...row, childId: kid } : row);
  }
  return out;
}

/**
 * Every live row of one person. A person can sign in with more than
 * one email (the app links a purchase email to a sign-in email), and
 * the rule has to see the number and the Stay together.
 */
export async function getOwnRowsAcross(
  emails: string | string[],
  lookUp: KidOfNumber = kidOfNumber
): Promise<OwnSponsorshipRow[]> {
  const list = Array.isArray(emails) ? emails : [emails];
  const wanted = [...new Set(list.map(email => (email || '').trim().toLowerCase()).filter(Boolean))];
  const seen = new Set<string>();
  const out: OwnSponsorshipRow[] = [];
  for (const email of wanted) {
    for (const row of await getOwnSponsorshipRows(email)) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      out.push(row);
    }
  }
  return withKidOfNumber(out, lookUp);
}

/**
 * The Stay that pays for this kid, for the person these rows belong
 * to. First the page number itself, then any other number this person
 * holds that points at the same kid.
 */
export async function stayForKidInRows(
  rows: OwnSponsorshipRow[],
  page: KidPage,
  lookUp: KidOfNumber = kidOfNumber
): Promise<StayForKid | null> {
  const covered = numbersCoveredByStay(rows);
  if (covered.size === 0) return null;

  const n = page.shirtNumber;
  if (typeof n === 'number') {
    const stay = covered.get(n);
    if (stay) return { stay, shirtNumber: n };
  }
  if (!page.recordId) return null;
  for (const [held, stay] of covered) {
    if ((await kidBehind(held, lookUp)) === page.recordId) return { stay, shirtNumber: held };
  }
  return null;
}

/** The same question, starting from the emails of one person. */
export async function findStayForKid(
  emails: string | string[],
  page: KidPage,
  lookUp: KidOfNumber = kidOfNumber
): Promise<StayForKid | null> {
  return stayForKidInRows(await getOwnRowsAcross(emails, lookUp), page, lookUp);
}

/**
 * True when one of these rows already pays monthly for this kid and
 * names the kid only by a shirt number. A Stay claimed on a number
 * past the roster ends up that way: the row carries the number and no
 * kid id, so a look by kid id does not find it.
 */
export async function paysForKidByNumber(
  rows: OwnSponsorshipRow[],
  recordId: string | null | undefined,
  lookUp: KidOfNumber = kidOfNumber
): Promise<boolean> {
  if (!recordId) return false;
  for (const row of rows) {
    if (row.status !== 'Active' || !(Number(row.monthlyAmount ?? 0) > 0)) continue;
    const n = row.claimedShirtNumber;
    if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) continue;
    if ((await kidBehind(n, lookUp)) === recordId) return true;
  }
  return false;
}
