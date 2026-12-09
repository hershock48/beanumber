/**
 * The small decisions around starting a $25 a month sponsorship and
 * landing back from Stripe. Kept free of the database and of Stripe so
 * they can be tested on their own (tests/sponsor-checkout-guard.test.ts).
 *
 * Used by /api/create-sponsor-checkout (one monthly per person per
 * kid) and by /sponsor/welcome (name the kid, link back to the page).
 */

/** A sponsorship row that is paying monthly right now. Same test the
 *  kid page uses for viewer_is_sponsor: Active and more than $0. */
export function isPayingRow(
  row: { status?: string | null; monthlyAmount?: string | number | null } | null | undefined
): boolean {
  if (!row) return false;
  return row.status === 'Active' && Number(row.monthlyAmount ?? 0) > 0;
}

/** A live Stripe subscription that is a sponsorship of this kid.
 *  Reads the metadata create-sponsor-checkout writes on the
 *  subscription. */
export function subscriptionIsForChild(
  metadata: Record<string, string> | null | undefined,
  childRecordId: string
): boolean {
  if (!metadata || !childRecordId) return false;
  return metadata.order_type === 'sponsorship' && metadata.child_record_id === childRecordId;
}

/** What the button shows when the sponsorship already exists. */
export function alreadySponsoringMessage(childDisplayName: string): string {
  const first = (childDisplayName || '').trim().split(/\s+/)[0];
  return first
    ? `You already sponsor ${first} every month. Nothing new was charged.`
    : 'You already have this monthly sponsorship. Nothing new was charged.';
}

export interface SponsorWelcome {
  /** Full display name of the kid, as the checkout carried it. */
  childDisplayName: string;
  firstName: string;
  /** The kid page to send them back to, when the checkout began on one. */
  number: number | null;
}

/**
 * Read a finished sponsorship checkout for the thank-you page. Returns
 * null for anything that is not a completed sponsorship with a named
 * kid, and the page then shows its plain version.
 */
export function welcomeFromCheckout(
  session:
    | {
        mode?: string | null;
        status?: string | null;
        metadata?: Record<string, string> | null;
      }
    | null
    | undefined
): SponsorWelcome | null {
  if (!session || session.mode !== 'subscription' || session.status !== 'complete') return null;
  const meta = session.metadata || {};
  if (meta.order_type !== 'sponsorship') return null;
  const childDisplayName = (meta.child_display_name || '').trim();
  if (!childDisplayName) return null;
  const raw = meta.claim_shirt_number || meta.page_shirt_number || '';
  const n = /^\d{1,6}$/.test(raw) ? parseInt(raw, 10) : 0;
  return {
    childDisplayName,
    firstName: childDisplayName.split(/\s+/)[0],
    number: n > 0 ? n : null,
  };
}

/** How long after a sponsorship checkout was started its return trip may sign the payer in. */
export const INSTANT_SIGN_IN_WINDOW_SECONDS = 30 * 60;
/** Anything on file for the email older than this is a person we already knew. */
export const NEW_PERSON_GRACE_SECONDS = 10 * 60;

/**
 * The payer's email, when this is a paid sponsorship checkout that was
 * started in the last half hour. Null for anything else.
 *
 * This is half of the "sign them in after they pay" rule
 * (/api/sponsor/after-checkout). The email is whatever was typed at
 * Stripe and nobody has proven they own it, so on its own it is NOT
 * enough to open an account: the route also requires that we knew
 * nothing about the email before this payment (knownBeforeCutoff).
 * Otherwise anyone could pay $25 under someone else's email and walk
 * into that person's account.
 */
export function freshSponsorPayer(
  session:
    | {
        mode?: string | null;
        status?: string | null;
        payment_status?: string | null;
        created?: number | null;
        metadata?: Record<string, string> | null;
        customer_details?: { email?: string | null } | null;
        customer_email?: string | null;
      }
    | null
    | undefined,
  now: Date = new Date()
): string | null {
  if (!session || session.mode !== 'subscription' || session.status !== 'complete') return null;
  if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') return null;
  if ((session.metadata || {}).order_type !== 'sponsorship') return null;
  const created = Number(session.created);
  const nowSec = Math.floor(now.getTime() / 1000);
  if (!Number.isFinite(created) || created <= 0) return null;
  if (created > nowSec + 60 || nowSec - created > INSTANT_SIGN_IN_WINDOW_SECONDS) return null;
  const email = (session.customer_details?.email || session.customer_email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/**
 * Rows for the payer's email made before this moment mean we already
 * knew them. Everything this checkout wrote is newer: the webhook runs
 * after the payment, seconds before the browser comes back. The
 * checkout's own start time is not enough of a line, because a checkout
 * can sit open for a day.
 */
export function knownBeforeCutoff(sessionCreated: number, now: Date = new Date()): Date {
  const nowSec = Math.floor(now.getTime() / 1000);
  return new Date(Math.max(sessionCreated, nowSec - NEW_PERSON_GRACE_SECONDS) * 1000);
}
