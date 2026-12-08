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
