/**
 * A donor's real totals (2026-12-17).
 *
 * `donors.total_lifetime_giving`, `first_donation_date` and
 * `most_recent_donation` came across from the old system and nothing
 * has written to them since May 2026, so the donor pages showed old
 * totals and sorted by old dates. They still hold gifts from before
 * the `donations` table starts (April 2026), so they can't be dropped.
 *
 * The stored total covers every gift up to and including the stored
 * last-gift date. Each gift in `donations` after that date is added on
 * top. A donor with no stored date gets the full sum of their gifts.
 *
 * Worked out when the page loads. Nothing is written back.
 */

export interface StoredDonorTotals {
  total: string | number | null | undefined;
  firstGift: string | Date | null | undefined;
  lastGift: string | Date | null | undefined;
}

export interface GiftRow {
  date: string | Date | null | undefined;
  amount: string | number | null | undefined;
  status: string | null | undefined;
}

export interface DonorTotals {
  lifetimeGiving: number;
  firstGift: string | null;
  lastGift: string | null;
}

/** YYYY-MM-DD, or null when there is no usable date. */
function day(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const s = value instanceof Date ? value.toISOString() : value;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

function cents(value: string | number | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function donorTotals(stored: StoredDonorTotals, gifts: GiftRow[]): DonorTotals {
  const storedLast = day(stored.lastGift);
  let total = cents(stored.total);
  let first = day(stored.firstGift);
  let last = storedLast;

  for (const gift of gifts) {
    // Refunded and failed rows are not gifts.
    if ((gift.status ?? '').toLowerCase() !== 'succeeded') continue;
    const when = day(gift.date);
    if (!when) continue;
    if (!storedLast || when > storedLast) total += cents(gift.amount);
    if (!first || when < first) first = when;
    if (!last || when > last) last = when;
  }

  return { lifetimeGiving: total / 100, firstGift: first, lastGift: last };
}
