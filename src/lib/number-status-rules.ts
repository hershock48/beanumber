/**
 * The pure rules behind lib/number-status, with no imports so the
 * test runner (no '@/' alias) can load them. See number-status.ts.
 */

/**
 * BAN's own inboxes. Market-booth sales and Kevin's own $25 gifts were
 * typed in under kevin@beanumber.org, so a row there is never the
 * person with the shirt: it never blocks a claim and never gets a
 * holder email (Kevin, 2026-12-04: the worst case is someone with the
 * right shirt who can't claim it).
 */
export const BAN_INBOX_EMAILS: readonly string[] = ['kevin@beanumber.org'];

export function isBanInbox(email: string | null | undefined): boolean {
  return BAN_INBOX_EMAILS.includes((email || '').trim().toLowerCase());
}

/**
 * yours    the reporter already holds it
 * free     nobody blocks a claim: claim it on the kid page
 * taken    someone else's hold blocks a claim; Kevin sorts it out
 * no_kid   no kid sits behind this number
 * unknown  we couldn't check (database trouble); Kevin checks by hand
 */
export type NumberStatus = 'yours' | 'free' | 'taken' | 'no_kid' | 'unknown';

export interface NumberHold {
  sponsorshipId: string;
  email: string;
  name: string | null;
  status: string;
  monthlyAmount: number;
  createdAt: string | null;
  /** Whether the claim path counts this row (isNumberClaimedByOtherEmail):
   *  an Active or Holder row carrying the number, outside BAN's inbox.
   *  False for Cancelled rows, BAN-inbox rows, and older Holder rows
   *  that point at the kid without recording the number. */
  blocksClaim: boolean;
}

/** Every number in what someone typed ("34", "#34 and 61", "34, 61"). */
export function parseShirtNumbers(text: string): number[] {
  const out: number[] = [];
  // "2 shirts" or "3 of them" is a count, not a shirt number. Plural
  // only, and never after "#": "#34 shirt" is shirt 34.
  const cleaned = (text || '').replace(/(?<!#)\b\d{1,2}\s*(?:shirts|tees|t-shirts|of them)\b/gi, ' ');
  for (const m of cleaned.matchAll(/\d{1,4}/g)) {
    const n = Number(m[0]);
    if (n >= 1 && !out.includes(n)) out.push(n);
    if (out.length >= 12) break;
  }
  return out;
}

/** What `email` can do about a number. "taken" mirrors the claim path
 *  exactly, so the screen never promises a claim the site refuses. */
export function statusFor(
  email: string,
  kid: { exists: boolean; reserved?: boolean },
  holds: Array<Pick<NumberHold, 'email' | 'status' | 'blocksClaim'>>
): NumberStatus {
  if (!kid.exists) return 'no_kid';
  const me = email.trim().toLowerCase();
  const mine = holds.some(
    h => h.email.trim().toLowerCase() === me && (h.status === 'Active' || h.status === 'Holder')
  );
  if (mine) return 'yours';
  // A kid held back for the auction refuses every claim.
  if (kid.reserved) return 'taken';
  if (holds.some(h => h.blocksClaim && h.email.trim().toLowerCase() !== me)) return 'taken';
  return 'free';
}

/** Rows Kevin can release with the button: everything except a live
 *  $25/mo sponsorship, where moving the number changes who they
 *  sponsor. Cancelled rows pay nothing whatever amount they carry. */
export function isReleasable(h: Pick<NumberHold, 'status' | 'monthlyAmount'>): boolean {
  return !(h.status === 'Active' && h.monthlyAmount > 0);
}
