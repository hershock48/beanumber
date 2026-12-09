/**
 * The small decisions around starting a $25 a month sponsorship and
 * landing back from Stripe. Kept free of the database and of Stripe so
 * they can be tested on their own (tests/sponsor-checkout-guard.test.ts).
 *
 * Used by /api/create-sponsor-checkout (one monthly per person per
 * kid) and by /sponsor/welcome (name the kid, link back to the page).
 */
import crypto from 'crypto';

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
/**
 * How long the session from paying lasts. One day, not the usual year:
 * the email was typed at Stripe and nobody has proven they own it. The
 * link in the welcome email gives the long session, and the inbox is
 * the proof.
 */
export const INSTANT_SESSION_SECONDS = 24 * 60 * 60;

/**
 * Cookie that ties a checkout to the browser that started it. The
 * checkout carries only a hash of its value, so knowing the checkout id
 * (it is in the address bar, in history, in any link that was shared)
 * is not enough to be signed in.
 */
export const CHECKOUT_BROWSER_COOKIE = 'ban_sponsor_checkout';
export const CHECKOUT_BROWSER_COOKIE_PATH = '/api/sponsor/after-checkout';
/** Checkout metadata key holding the hash. */
export const CHECKOUT_BROWSER_METADATA_KEY = 'browser_key_hash';

const hashBrowserKey = (key: string) => crypto.createHash('sha256').update(key).digest('hex');

/** A fresh key for the cookie, and the hash that rides the checkout. */
export function newCheckoutBrowserKey(): { key: string; hash: string } {
  const key = crypto.randomBytes(32).toString('base64url');
  return { key, hash: hashBrowserKey(key) };
}

/** Whether this browser's cookie is the one the checkout was started with. */
export function browserStartedCheckout(
  cookieValue: string | null | undefined,
  metadata: Record<string, string> | null | undefined
): boolean {
  const want = (metadata || {})[CHECKOUT_BROWSER_METADATA_KEY] || '';
  if (!cookieValue || want.length !== 64) return false;
  const got = Buffer.from(hashBrowserKey(cookieValue));
  const expected = Buffer.from(want);
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

/**
 * The payer's email, when this is a paid sponsorship checkout that was
 * started in the last half hour. Null for anything else.
 *
 * This is half of the "sign them in after they pay" rule
 * (/api/sponsor/after-checkout). The email is whatever was typed at
 * Stripe and nobody has proven they own it, so on its own it is NOT
 * enough to open an account: the route also requires that we knew
 * nothing about the email before this payment (paidAt), and that the
 * browser asking is the one that started the checkout. Otherwise anyone
 * could pay $25 under someone else's email and walk into that person's
 * account.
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
 * The moment the payment went through: when Stripe made the
 * subscription. Rows for the payer's email older than this mean we
 * already knew them. Everything this checkout wrote is newer, because
 * the webhook only runs after the payment. Null when the checkout
 * carries no subscription to read it from, and then nobody is signed in.
 *
 * The checkout's own start time is not the line: a checkout can sit
 * open for a day, and whatever the real owner of the email did in that
 * day must count as "we knew them".
 */
export function paidAt(
  session: { subscription?: unknown } | null | undefined
): { at: Date; subscriptionId: string } | null {
  const sub = session?.subscription;
  if (!sub || typeof sub !== 'object') return null;
  const { id, created } = sub as { id?: unknown; created?: unknown };
  const sec = Number(created);
  if (typeof id !== 'string' || !id.startsWith('sub_')) return null;
  if (!Number.isFinite(sec) || sec <= 0) return null;
  return { at: new Date(sec * 1000), subscriptionId: id };
}
