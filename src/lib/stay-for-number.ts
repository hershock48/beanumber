/**
 * Which number a Stay belongs to when the records never joined them.
 *
 * A shirt bought with Stay ($25 a month) makes a paying sponsorship
 * row at checkout with no kid and no number on it. The buyer has not
 * met their kid yet, and nobody matches them (CLAUDE.md, rule 1). When
 * the buyer later enters the number from their shirt, that claim is
 * meant to land on the paying row (src/lib/claim-number.ts). Claims
 * made before that was built made a second, $0 Holder row for the
 * number and left the paying row blank. The person then reads as a
 * holder on their own kid: asked to sponsor a second time, no penpal,
 * no report card emails, while paying every month.
 *
 * This is the read-side answer. It writes nothing and assigns no kid.
 * It says only this: the person claimed number N themselves, they have
 * a Stay that is tied to nothing, and the Stay began on or before the
 * day they claimed. So the Stay is the one that came with that shirt.
 *
 * Oldest Stay first, and each Stay goes to the earliest number its
 * owner claimed, on or after the day the Stay began, that has no
 * monthly of its own. A Stay bought after a number was claimed belongs
 * to a newer shirt, so it never reaches back to the older number.
 *
 * The claim reads this rule too (stayIsSpokenFor, used by
 * src/lib/claim-number.ts). A Stay that already pays for a number its
 * owner holds is left where it is when that person claims another
 * shirt, or one $25 a month would change kids as a side effect.
 *
 * Known limit: a Stay added from the order page AFTER the number was
 * claimed (the 45 day "Stay in their life" ask) is dated later than
 * the claim, so this rule does not count it unless both happened on
 * the same UTC day. The row carries nothing that tells that Stay from
 * one bought with a newer shirt.
 *
 * Known limit: a number is matched to its own monthly by the number or
 * by the kid id stored on the two rows. A claim past the roster writes
 * the number and no kid id, and a monthly started from the kid's page
 * writes the kid id and no number, so the rule cannot see that pair as
 * the same kid. It only matters when the same person also has a loose
 * Stay that began before that claim, which the bind in
 * src/lib/claim-number.ts does not leave behind. Filling the kid id in
 * from the number was tried and made the readers disagree with each
 * other, so the rows are read as stored everywhere.
 *
 * Kept free of the database so it can be tested on its own
 * (tests/stay-for-number.test.ts). The reads live in db/queries.ts.
 */
export interface OwnSponsorshipRow {
  id: string;
  status: string | null;
  monthlyAmount: string | number | null;
  childId: string | null;
  childIdLegacy: string | null;
  claimedShirtNumber: number | null;
  /** YYYY-MM-DD. */
  sponsorshipStartDate: string | null;
  childRevealedAt: Date | string | null;
  createdAt: Date | string | null;
}

const isPaying = (row: OwnSponsorshipRow): boolean =>
  row.status === 'Active' && Number(row.monthlyAmount ?? 0) > 0;

const legacyOf = (row: OwnSponsorshipRow): string => (row.childIdLegacy || '').trim();

/** The UTC day of a date column or a timestamp. Empty when unknown. */
function dayOf(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/** A paying row with no kid and no number on it. */
export function isLooseStay(row: OwnSponsorshipRow): boolean {
  return (
    isPaying(row) &&
    !row.childId &&
    !legacyOf(row) &&
    (row.claimedShirtNumber === null || row.claimedShirtNumber === undefined)
  );
}

interface StayCover {
  n: number;
  stay: OwnSponsorshipRow;
  /** The number was claimed on the very day the Stay began. */
  sameDay: boolean;
}

/** Each number one person holds that a loose Stay pays for. */
function coversOf(rows: OwnSponsorshipRow[]): StayCover[] {
  const covers: StayCover[] = [];
  const live = rows.filter(row => row.status === 'Active' || row.status === 'Holder');

  const stays = live
    .filter(isLooseStay)
    .map(row => ({ row, began: dayOf(row.sponsorshipStartDate) || dayOf(row.createdAt) }))
    .filter(stay => stay.began)
    .sort((a, b) => a.began.localeCompare(b.began) || a.row.id.localeCompare(b.row.id));
  if (stays.length === 0) return covers;

  // The numbers this person holds, and the day they claimed each. The
  // start date is the claim day and never moves. The reveal time is
  // second: it is stamped again when a kid who left is replaced, which
  // would make an old claim look new.
  const held = new Map<number, { claimed: string; rows: OwnSponsorshipRow[] }>();
  for (const row of live) {
    const n = row.claimedShirtNumber;
    if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) continue;
    const claimed =
      dayOf(row.sponsorshipStartDate) || dayOf(row.childRevealedAt) || dayOf(row.createdAt);
    const entry = held.get(n);
    if (!entry) {
      held.set(n, { claimed, rows: [row] });
    } else {
      entry.rows.push(row);
      if (claimed && (!entry.claimed || claimed < entry.claimed)) entry.claimed = claimed;
    }
  }

  // A number is already paid for when a paying row sits on the number
  // itself, or on the same kid as a row that holds it.
  const tied = live.filter(row => isPaying(row) && !isLooseStay(row));
  const paidFor = (n: number, holding: OwnSponsorshipRow[]): boolean =>
    tied.some(
      pay =>
        pay.claimedShirtNumber === n ||
        holding.some(
          hold =>
            (!!hold.childId && pay.childId === hold.childId) ||
            (!!legacyOf(hold) && legacyOf(pay) === legacyOf(hold))
        )
    );

  const open = [...held.entries()]
    .filter(([n, entry]) => entry.claimed && !paidFor(n, entry.rows))
    .map(([n, entry]) => ({ n, claimed: entry.claimed }))
    .sort((a, b) => a.claimed.localeCompare(b.claimed) || a.n - b.n);

  for (const stay of stays) {
    const at = open.findIndex(number => number.claimed >= stay.began);
    if (at === -1) continue;
    covers.push({ n: open[at].n, stay: stay.row, sameDay: open[at].claimed === stay.began });
    open.splice(at, 1);
  }
  return covers;
}

/**
 * For one person: each number they hold that a loose Stay pays for,
 * with the Stay. Pass every live (Active or Holder) row of that
 * person, across all of their emails.
 */
export function numbersCoveredByStay(rows: OwnSponsorshipRow[]): Map<number, OwnSponsorshipRow> {
  const covered = new Map<number, OwnSponsorshipRow>();
  for (const cover of coversOf(rows)) covered.set(cover.n, cover.stay);
  return covered;
}

/**
 * True when this Stay already pays for a number its owner holds, so a
 * claim of ANOTHER number must not take it. Only a number claimed on a
 * later day than the Stay began counts here. On the same day the rows
 * cannot tell "bought the shirt with Stay and claimed it" from "claimed
 * an old shirt, then bought a new one with Stay", and in the second
 * case the Stay has to follow the new shirt. So a same-day pairing is
 * read as paid on the pages but is not locked in place.
 */
export function stayIsSpokenFor(rows: OwnSponsorshipRow[], stayId: string): boolean {
  return coversOf(rows).some(cover => cover.stay.id === stayId && !cover.sameDay);
}

/** The loose Stay that pays for number N, or null. */
export function stayForNumber(
  rows: OwnSponsorshipRow[],
  shirtNumber: number
): OwnSponsorshipRow | null {
  return numbersCoveredByStay(rows).get(shirtNumber) ?? null;
}

/**
 * Who else gets a kid's report card or letter email. The email goes to
 * Active sponsorships of the kid. Someone whose Stay was never tied to
 * their number holds the number on a Holder row and would be missed.
 *
 * `holders` are the Holder rows on this kid that carry a number.
 * `rowsByEmail` holds every live row of each of those emails, keyed by
 * the lowercased address. Returns the holder rows to add, one per
 * person.
 */
export function holdersPaidByStay<T extends { sponsorEmail: string | null; claimedShirtNumber: number | null }>(
  holders: T[],
  rowsByEmail: Map<string, OwnSponsorshipRow[]>
): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const holder of holders) {
    const email = (holder.sponsorEmail || '').trim().toLowerCase();
    const n = holder.claimedShirtNumber;
    if (!email || seen.has(email) || typeof n !== 'number') continue;
    if (stayForNumber(rowsByEmail.get(email) ?? [], n)) {
      seen.add(email);
      out.push(holder);
    }
  }
  return out;
}
