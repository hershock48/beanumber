/**
 * The pure rules behind lib/number-status, with no imports so the
 * test runner (no '@/' alias) can load them. See number-status.ts.
 */

export type NumberStatus = 'yours' | 'free' | 'taken' | 'no_kid';

export interface NumberHold {
  sponsorshipId: string;
  email: string;
  name: string | null;
  status: string;
  monthlyAmount: number;
  createdAt: string | null;
}

/** Every number in what someone typed ("34", "#34 and 61", "34, 61"). */
export function parseShirtNumbers(text: string): number[] {
  const out: number[] = [];
  for (const m of (text || '').matchAll(/\d{1,4}/g)) {
    const n = Number(m[0]);
    if (n >= 1 && !out.includes(n)) out.push(n);
    if (out.length >= 12) break;
  }
  return out;
}

/** What `email` can do about a number, given its kid and its holds.
 *  "taken" mirrors the claim path (isNumberClaimedByOtherEmail): an
 *  Active or Holder row under another email blocks a claim. */
export function statusFor(
  email: string,
  hasKid: boolean,
  holds: Array<Pick<NumberHold, 'email' | 'status'>>
): NumberStatus {
  if (!hasKid) return 'no_kid';
  const me = email.trim().toLowerCase();
  const live = holds.filter(h => h.status === 'Active' || h.status === 'Holder');
  if (live.some(h => h.email.trim().toLowerCase() === me)) return 'yours';
  if (live.length > 0) return 'taken';
  return 'free';
}

/** Rows a holder can be released from: claims that pay nothing. A
 *  $25/mo row is a sponsorship of that kid, so moving it is a
 *  conversation, not a button. */
export function isReleasable(h: Pick<NumberHold, 'status' | 'monthlyAmount'>): boolean {
  return (h.status === 'Holder' || h.status === 'Cancelled') && h.monthlyAmount <= 0;
}
