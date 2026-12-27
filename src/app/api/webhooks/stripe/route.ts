import { shirtConfirmationEmail, type ShirtConfirmationData } from '@/lib/shirt-confirmation-email';
import { numberPlace, pieceName } from '@/lib/printful/shipped-email';
import { itemsJsonFromMetadata } from '@/lib/items-meta';
import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import {
  invoicePaymentIntentId,
  renewalInputFromInvoice,
  renewalNeedsPaymentIntent,
  subscriptionPeriodEnd,
} from '@/lib/stripe-invoice';
import { sendEmail } from '@/lib/email';
import {
  mirrorToPostgres,
  mirrorDonation,
  mirrorSponsorship,
  mirrorSubscription,
  mirrorSubscriptionDeleted,
  mirrorRefund,
  mirrorDripFields,
  mirrorCommunication,
  findDonationByPaymentIntent,
} from '@/lib/db/webhook-bridge';
import { db } from '@/lib/db/client';
import { children, fulfillments } from '@/lib/db/schema';
import { and, asc, eq, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm';
import { upsertDonorByEmail } from '@/lib/db/mutations';
import { generateUniqueSponsorCode } from '@/lib/sponsor-codes';
import {
  getChildByRecordId,
  getDonorByEmail,
  getDonorByStripeCustomerId,
  getSponsorshipByStripeSubscriptionId,
  isNumberClaimedByOtherEmail,
} from '@/lib/db/queries';
import { legacyIdForShirtNumber } from '@/lib/claim-resolve';
import { CANONICAL_ROSTER_MAX } from '@/lib/roster-config';
import { getProduct } from '@/lib/products';
import { submitPrintfulOrder } from '@/lib/printful/orders';
import { GIFT_NOTE_FIELD, MONTHLY_NOTE, REORDER_NOTE, adminMakerLine, giftNoteNotesLine, sameNumberNote } from '@/lib/printful/orders-copy';
import { formatShirtNumber } from '@/lib/custom-numbers';
import { isSessionRetryConflict, isUniqueViolation } from '@/lib/fulfillment-conflict';
import { customNumberNotesLine } from '@/lib/custom-numbers';
import { numberLeaders } from '@/lib/shared-numbers';
import {
  HAND_NOTE,
  HAND_NOTE_MONTHLY,
  STAY_UPGRADE_ORDER_TYPE,
  STAY_UPGRADE_SESSION_KEY,
  stayUpgradeDrip,
  stayUpgradeNoteUpdates,
} from '@/lib/stay-upgrade';
import { getEmailConfig } from '@/lib/env';
import { CHRISTMAS } from '@/lib/christmas';
import { christmasRaised } from '@/lib/christmas-progress';
import { isShippable, shippingFromSessionOrStripe } from '@/lib/stripe-shipping';
import { heyName, isPlaceholderName, resolveBuyerName } from '@/lib/greeting-name';
import { handleCheckoutSessionExpired } from '@/lib/abandoned-checkout';
import { signedKidPageUrl } from '@/lib/recovery-tokens';
import { todayInMichigan } from '@/lib/admin/format-day';

// Allow up to 60 seconds for the webhook handler. The default 10s on
// Hobby plans is too tight. A shirt order does several Postgres writes,
// email sends, and Stripe subscription backfills.
//
// 2026-09-14: Postgres-only. Every Airtable branch that used to run
// beside these writes (the "dual-write window" from June 2026) is gone.
// Airtable was retired account-wide in August 2026.
export const maxDuration = 60;

const SHIRT_PRICE = 25; // dollars — used for subscription unit_amount and sponsorship records

// Initialize Stripe lazily
async function getStripe() {
  const StripeModule = (await import('stripe')).default;
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    console.error('[Webhook] STRIPE_SECRET_KEY is not set');
    throw new Error('Payment system configuration error');
  }
  return new StripeModule(secretKey, {
    apiVersion: '2025-12-15.clover',
  });
}

// Validate required environment variables for webhook
function validateWebhookEnvVars() {
  const required = {
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    DATABASE_URL: process.env.DATABASE_URL,
  };
  
  const missing = Object.entries(required)
    .filter(([_, value]) => !value)
    .map(([key]) => key);
  
  if (missing.length > 0) {
    console.error('[Webhook] Missing required environment variables:', missing);
    // Don't throw - log and continue (webhook should still respond to Stripe)
  }
}


// Map free-text referral answer to one of the How They Heard single-select choices.
// Everything that doesn't match goes to Notes verbatim.
function classifyReferral(raw: string): { choice: string | null; rawNote: string } {
  const text = raw.trim();
  if (!text) return { choice: null, rawNote: '' };
  const lower = text.toLowerCase();

  if (/instagram|facebook|tiktok|twitter|x\.com|social|insta|fb|ig/.test(lower)) {
    return { choice: 'Social media', rawNote: text };
  }
  if (/shirt|tee|t-shirt/.test(lower)) {
    return { choice: 'Saw a shirt', rawNote: text };
  }
  if (/church|pastor|congregation|sermon/.test(lower)) {
    return { choice: 'Church', rawNote: text };
  }
  if (/event|fundrais|gala|dinner|speak/.test(lower)) {
    return { choice: 'Event', rawNote: text };
  }
  if (/news|article|podcast|radio|tv|press|media/.test(lower)) {
    return { choice: 'News/Media', rawNote: text };
  }
  if (/search|google|bing|duckduckgo/.test(lower)) {
    return { choice: 'Web search', rawNote: text };
  }
  if (/friend|family|mom|dad|sister|brother|told me|mentioned|referr|word of mouth|recommend/.test(lower)) {
    return { choice: 'Word of mouth', rawNote: text };
  }
  if (/sponsor/.test(lower)) {
    return { choice: 'Sponsor referral', rawNote: text };
  }
  return { choice: 'Other', rawNote: text };
}

// ---------------------------------------------------------------------------
// Fulfillment record auto-creation
// ---------------------------------------------------------------------------
// Determines print ink color based on shirt color. Dark shirts get white
// ink, light shirts get black ink. The function name and the column
// names (vinyl_front / vinyl_back) are legacy from the HTV
// production era; production is now screen-printed but the semantics —
// what color sits on the shirt — are identical.
//
// 2026 lineup: Onyx → white ink. Sky / Meadow / Blossom → black ink.
// Old colorways (Black, Grey, Pink, Yellow, White) still mapped here so
// any in-flight historical orders / portal redirects still resolve.
function vinylColorForShirt(shirtColor: string): string {
  const lower = shirtColor.toLowerCase();
  if (lower === 'onyx' || lower === 'black' || lower === 'grey' || lower === 'gray') return 'White';
  return 'Black'; // Sky, Meadow, Blossom, White, Pink, Yellow, etc.
}

// Creates one fulfillments row per shirt. Non-fatal: if this
// fails the order still succeeds. Called from all three shirt flows.
// Idempotency guard for Stripe webhook retries (2026-07-10). When
// stripeSessionId + itemIndex are both provided, we skip the INSERT
// if a matching row already exists. The partial unique index at
// fulfillments_session_item_uniq_idx catches concurrent-retry doubles
// that slip past this app-layer pre-check. Callers that don't have a
// session id (backfills, manual inserts) omit both and get the old
// behavior — the index doesn't apply to NULL rows.
async function createFulfillmentRecord(opts: {
  // Stockpile model (May 2026 forward): shirts ship from pre-printed stock,
  // so the order # / matched child are no longer known at purchase time.
  // Kevin grabs a shirt that matches color+size from the pile, then
  // reconciles the number into the Fulfillment row when shipping.
  shirtNumber?: number | null;     // optional under stockpile model
  design: string;        // 2026 lineup: always "Number Tee" — must match singleSelect
  shirtColor: string;    // e.g. "Black" — must match singleSelect
  shirtSize: string;     // e.g. "L" — must match singleSelect
  buyerName: string;
  buyerEmail: string;
  address: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    postal_code?: string;
  } | null;
  childName?: string | null;       // optional under stockpile model
  orderDate: string;     // ISO date string
  notes?: string;
  // Idempotency fields — both required for the guard to fire. Legacy
  // callers (backfill scripts) can omit and get the old behavior.
  stripeSessionId?: string;
  itemIndex?: number;
  /**
   * Market-booth sale (session.metadata.sold_in_person). The buyer
   * walked away with the shirt in hand, so the row lands as
   * 'Handed in Person' instead of 'Not Shipped' — it never enters
   * the admin To Ship queue (which filters shipping = 'Not Shipped')
   * and shows under the Shipped tab with an "In person" tag instead.
   * Discovered 2026-07-19: farmers-market sales were entering the
   * queue identically to online orders, so Kevin couldn't tell which
   * buyers already had their shirts.
   */
  soldInPerson?: boolean;
  /**
   * Catalog id (src/lib/products.ts) and who makes it. 'printful' rows
   * are handed to src/lib/printful/orders.ts right after the insert;
   * 'inhouse' (the default) is Kevin's queue. Returns the row id so the
   * caller can do that hand-off.
   */
  productId?: string;
  fulfillmentSource?: 'inhouse' | 'printful';
  /** Name on Stripe's shipping form, when it differs from the buyer (a gift). */
  shipName?: string | null;
}): Promise<string | null> {
  const vinylFront = vinylColorForShirt(opts.shirtColor);
  const vinylBack = vinylColorForShirt(opts.shirtColor);
  const source = opts.fulfillmentSource ?? 'inhouse';

  // Postgres is the source of truth; the admin shirts-to-ship queue
  // reads fulfillments.* here.
  //
  //    Discovered 2026-07-08: webhook was still Airtable-only, so every
  //    shirt order after 2026-06-22 (Postgres cutover date) silently
  //    skipped the Postgres fulfillments table. Admin "shirts to ship"
  //    card read empty even when real orders were sitting in donations.
  try {
    // Idempotency pre-check — cheap query to skip a retry before we
    // hit the partial unique index. The index is still the last line
    // of defense against concurrent retries; this saves the noisy
    // 23505 error path in the common case of a sequential retry.
    if (opts.stripeSessionId && typeof opts.itemIndex === 'number') {
      const existing = await db
        .select({ id: fulfillments.id })
        .from(fulfillments)
        .where(
          and(
            eq(fulfillments.stripeSessionId, opts.stripeSessionId),
            eq(fulfillments.itemIndex, opts.itemIndex)
          )
        )
        .limit(1);
      if (existing.length > 0) {
        console.log(
          `[WH] Fulfillment already exists for session=${opts.stripeSessionId} item=${opts.itemIndex} — skipping duplicate insert.`
        );
        return existing[0].id;
      }
    }
    const inserted = await db.insert(fulfillments).values({
      orderNumber: typeof opts.shirtNumber === 'number' && !Number.isNaN(opts.shirtNumber) ? opts.shirtNumber : null,
      design: opts.design,
      shirtColor: opts.shirtColor,
      size: opts.shirtSize,
      vinylFront,
      vinylBack,
      buyerName: opts.buyerName,
      buyerEmail: opts.buyerEmail,
      // The name typed on Stripe's shipping form wins: a gift goes out
      // addressed to the person receiving it, not the buyer.
      shipName: opts.address ? (opts.shipName?.trim() || opts.buyerName) : null,
      shipStreet1: opts.address?.line1 || null,
      shipStreet2: opts.address?.line2 || null,
      shipCity: opts.address?.city || null,
      shipState: opts.address?.state || null,
      shipZip: opts.address?.postal_code || null,
      production: 'Pending',
      shipping: opts.soldInPerson ? 'Handed in Person' : 'Not Shipped',
      childName: opts.childName || null,
      orderDate: opts.orderDate,
      notes: opts.notes || null,
      stripeSessionId: opts.stripeSessionId ?? null,
      itemIndex: typeof opts.itemIndex === 'number' ? opts.itemIndex : null,
      productId: opts.productId ?? null,
      fulfillmentSource: source,
      printfulStatus: source === 'printful' ? 'unsubmitted' : null,
    }).returning({ id: fulfillments.id });
    const numLabel = typeof opts.shirtNumber === 'number' ? `#${opts.shirtNumber}` : '#TBD';
    console.log(`[WH] Fulfillment PG insert (${source}): ${numLabel} ${opts.design} / ${opts.shirtColor} / ${opts.shirtSize} / ${opts.buyerEmail}`);
    return inserted[0]?.id ?? null;
  } catch (err: unknown) {
    // Concurrent-retry defense: if the pre-check missed a race window
    // and both retries reached INSERT, the session-and-item unique
    // index fires 23505 on the second. Treat that as success (the first
    // insert already landed the row) — the retry was doing nothing anyway.
    //
    // Only that index. The other unique index on this table refuses a
    // second Printful row on one number, and that refusal means a paid
    // order has no row: it falls through to the alert below.
    if (isSessionRetryConflict(err)) {
      console.log(
        `[WH] Fulfillment already existed (unique-index caught retry) for session=${opts.stripeSessionId} item=${opts.itemIndex}.`
      );
      return null;
    }
    const message = err instanceof Error ? err.message : String(err);
    const numberRefused = isUniqueViolation(err);
    console.error('[WH] Fulfillment PG insert FAILED (queue will be missing this order):', message.slice(0, 300));


    // Ping Kevin inline so a PG-write failure isn't silently hidden
    // behind console noise. The admin queue reads Postgres now, so a
    // failed insert means a shirt Kevin can't see. This alert gives
    // him the order details to reconcile manually. Non-fatal: swallow
    // any send error so a bad SendGrid state can't cascade into the
    // whole webhook returning non-2xx (which would make Stripe retry
    // every part of the flow including the sponsor's confirmation).
    try {
      const alertTo = process.env.KEVIN_ALERT_EMAIL || 'kevin@beanumber.org';
      const escape = (s: string | null | undefined): string =>
        String(s ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      const numLabel =
        typeof opts.shirtNumber === 'number'
          ? `#${opts.shirtNumber}`
          : '#TBD (stockpile)';
      const shipLines = [
        opts.address?.line1,
        opts.address?.line2,
        [opts.address?.city, opts.address?.state, opts.address?.postal_code]
          .filter(Boolean)
          .join(', '),
      ]
        .filter(Boolean)
        .map(l => escape(l))
        .join('<br>');
      await sendEmail({
        to: { email: alertTo, name: 'Kevin' },
        subject: `[BAN] Fulfillment write FAILED — reconcile ${numLabel}`,
        html: `
          <p>Stripe webhook fired successfully, but the Postgres
          fulfillment insert failed. The shirt buyer sees a normal
          confirmation, but the admin shirts-to-ship queue is
          missing this order. Reconcile manually.</p>
          ${numberRefused ? `<p><strong>Why:</strong> the database refused a second Printful row on this number. The buyer has paid and nothing was sent to Printful. If this is a reorder, migration 0026 has not been applied yet.</p>` : ''}
          <p><strong>Number:</strong> ${escape(numLabel)}<br>
          <strong>Design:</strong> ${escape(opts.design)}<br>
          <strong>Color / Size:</strong> ${escape(opts.shirtColor)} / ${escape(opts.shirtSize)}<br>
          <strong>Buyer:</strong> ${escape(opts.buyerName)} &lt;${escape(opts.buyerEmail)}&gt;<br>
          ${opts.childName ? `<strong>Child:</strong> ${escape(opts.childName)}<br>` : ''}
          <strong>Order date:</strong> ${escape(opts.orderDate)}<br>
          ${opts.notes ? `<strong>Notes:</strong> ${escape(opts.notes)}<br>` : ''}
          </p>
          ${shipLines ? `<p><strong>Ship to:</strong><br>${shipLines}</p>` : ''}
          <p><strong>DB error:</strong> <code>${escape(message.slice(0, 300))}</code></p>
          <p style="font-size:12px;color:#888">Sent from stripe webhook, non-fatal path.</p>
        `,
      });
    } catch (alertErr) {
      console.warn(
        '[WH] Fulfillment failure alert to Kevin also failed:',
        alertErr instanceof Error
          ? alertErr.message.slice(0, 200)
          : String(alertErr).slice(0, 200)
      );
    }
  }
  return null;
}

// Find or create the donor row in Postgres. Dedupes by Stripe customer
// id first, then by lowercased email (upsertDonorByEmail), so a buyer
// who checks out twice with different capitalisation is one donor.
// Returns the donors.id uuid, or '' if the write failed. Callers pass
// the id along for logging; every downstream write re-resolves the
// donor by email inside the bridge, so an empty id never loses data.
//
// History: until 2026-09-14 this returned an Airtable record id. The
// June 27 incident (Airtable quota failures throwing here and bailing
// the webhook before the Postgres mirror ran) is why every Postgres
// write in this file is decoupled from the donor id.
async function findOrCreateDonor(
  stripeCustomerId: string | null,
  email: string | null,
  donorData: {
    name: string;
    organization?: string;
    email: string;
    phone?: string;
    address?: string;
    referral?: string;
  }
): Promise<string> {
  try {
    if (stripeCustomerId) {
      const byCustomer = await getDonorByStripeCustomerId(stripeCustomerId);
      if (byCustomer) {
        console.log('[WH] Found donor by Stripe Customer ID:', byCustomer.id);
        return byCustomer.id;
      }
    }

    const donorEmail = donorData.email || email || '';
    if (!donorEmail) {
      console.warn('[WH] findOrCreateDonor: no email on session, skipping donor row');
      return '';
    }

    // How-they-heard only lands on a brand-new donor. An existing row
    // may carry notes Kevin typed by hand; never overwrite those.
    const existing = await getDonorByEmail(donorEmail);
    const { choice, rawNote } =
      !existing && donorData.referral
        ? classifyReferral(donorData.referral)
        : { choice: null, rawNote: '' };

    const donor = await upsertDonorByEmail({
      email: donorEmail,
      name: donorData.name || null,
      organizationName: donorData.organization || null,
      phoneNumber: donorData.phone || null,
      mailingAddress: donorData.address || null,
      stripeCustomerId: stripeCustomerId || null,
      howTheyHeard: choice,
      notes: rawNote ? `Heard about BAN via: "${rawNote}"` : null,
    });
    console.log('[WH] Donor row ready:', donor.id, existing ? '(existing)' : '(new)');
    return donor.id;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[WH] findOrCreateDonor failed (non-fatal, bridge re-resolves by email):', message.slice(0, 300));
    return '';
  }
}

// Create or update donation record (idempotent)
async function upsertDonation(
  paymentIntentId: string,
  donationData: {
    sessionId: string;
    customerId: string | null;
    donorId: string;
    amount: number;
    currency: string;
    donationDate: string;
    isRecurring: boolean;
    subscriptionId: string | null;
    status: string;
    email: string;
    name: string;
    organization?: string;
    address?: any;
    donationSource?: string;
    notes?: string;
    // Legacy ChildID (HSP/BAN-005) when the caller knows which kid this
    // payment is for; resolved to a children FK inside the bridge.
    childLegacyId?: string;
  }
): Promise<string> {
  const finalNote = donationData.notes || undefined;

  // Idempotent on the payment intent id (see lib/db/mutations.ts
  // recordDonation), so a Stripe retry never double-books.
  const mirrored = await mirrorToPostgres(
    `donation ${paymentIntentId}`,
    () =>
      mirrorDonation({
        donor: {
          email: donationData.email,
          name: donationData.name || null,
          organizationName: donationData.organization || null,
          mailingAddress: donationData.address
            ? typeof donationData.address === 'string'
              ? donationData.address
              : JSON.stringify(donationData.address)
            : null,
          stripeCustomerId: donationData.customerId || null,
        },
        donation: {
          donationAmount: donationData.amount,
          currency: donationData.currency,
          donationSource: donationData.donationSource || 'Website',
          paymentStatus: donationData.status,
          recurringDonation: donationData.isRecurring,
          stripePaymentIntentId: paymentIntentId,
          stripeCheckoutSessionId: donationData.sessionId || null,
          stripeCustomerId: donationData.customerId || null,
          donorEmailAtDonation: donationData.email,
          donationNote: finalNote || null,
          donationDate: donationData.donationDate || null,
        },
        designatedChildLegacyId: donationData.childLegacyId ?? null,
      })
  );
  console.log('[WH] donation mirrored to Postgres:', paymentIntentId);

  return mirrored?.donation?.id ?? paymentIntentId;
}

// Create communication record (Postgres audit row for a sent email)
async function createCommunicationRecord(
  emailData: {
    email: string;
    subject: string;
    body: string;
    status: string;
    emailType?: string; // 'Thank You' (default) | 'Drip' | 'Receipt' | etc.
    // Stripe Payment Intent ID — used by the Postgres mirror to link
    // the row to the donations table. All current webhook call sites
    // are inside handleCheckoutSessionCompleted where paymentIntentId
    // is in scope; passing it lets the mirror produce a fully-linked
    // audit row instead of a floating one.
    stripePaymentIntentId?: string | null;
  }
): Promise<string> {
  // The email itself already went out; this is record-keeping.
  // mirrorToPostgres swallows errors so a Postgres outage cannot fail
  // the webhook.
  await mirrorToPostgres('communication', () =>
    mirrorCommunication({
      recipientEmail: emailData.email,
      subject: emailData.subject,
      status: emailData.status,
      emailType: emailData.emailType,
      stripePaymentIntentId: emailData.stripePaymentIntentId ?? null,
    })
  );

  return '';
}

// Send thank-you email via SendGrid
async function sendThankYouEmail(donationData: {
  email: string;
  name: string;
  amount: number;
  currency: string;
  isRecurring: boolean;
  donationDate: string;
}): Promise<void> {
  if (!donationData.email) {
    console.log('[Webhook] No customer email, skipping thank-you email');
    return;
  }

  const fromEmail = getEmailConfig().fromEmail;
  const firstName = heyName(donationData.name);
  const amountStr = `$${donationData.amount.toFixed(2)}`;
  // donationDate is a bare day ("2026-12-31"); print it as written.
  const dateStr = new Date(donationData.donationDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  // A monthly gift from /donate is monthly support, not a sponsorship.
  // Sponsors hold a number and a kid (CLAUDE.md non-negotiable 2);
  // this email goes to people who gave without either.
  const subject = donationData.isRecurring
    ? 'You are giving monthly now. Thank you.'
    : 'Thank you. This matters.';

  const html = `
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
            </head>
            <body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">

              <p style="margin-top: 0;">Hey ${firstName},</p>

              <p>I wanted to say thank you personally. Your ${donationData.isRecurring ? 'monthly ' : ''}gift of ${amountStr} goes directly to the ground. To a six-acre campus in Northern Uganda with a school built for 380 kids, a medical clinic that has treated 700+ patients, and vocational training where 60 women are learning trades.</p>

              ${donationData.isRecurring ? `<p>Giving monthly makes you part of the system that keeps this community running. I\u2019ll make sure you hear from us regularly so you can see exactly what your support is doing.</p>` : `<p>Even a one-time gift moves the needle here. If you ever want to go deeper (sponsor a child, visit the campus, or learn more about the work), I\u2019m always reachable.</p>`}

              <p style="color: #999; font-size: 14px; margin-top: 24px; margin-bottom: 4px;">Your receipt:</p>
              <p style="font-size: 14px; color: #555; margin-top: 0;">
                ${amountStr} \u00b7 ${donationData.isRecurring ? 'Monthly recurring' : 'One-time'} \u00b7 ${dateStr}<br>
                <span style="font-size: 13px; color: #999;">Be A Number, International is a 501(c)(3) public charity (EIN 93-1948872). No goods or services were provided in exchange for this gift.</span>
              </p>

              <p>Thanks for being part of this,<br>
              <strong>Kevin</strong></p>

              <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">

              <p style="font-size: 12px; color: #999; line-height: 1.5;">
                Be A Number, International<br>
                <a href="https://www.beanumber.org" style="color: #D4A843;">beanumber.org</a> &nbsp;\u00b7&nbsp;
                <a href="mailto:Kevin@beanumber.org" style="color: #D4A843;">Kevin@beanumber.org</a>
              </p>
            </body>
          </html>
        `;

  const result = await sendEmail({
    to: { email: donationData.email, name: donationData.name },
    from: { email: fromEmail, name: 'Kevin at Be A Number' },
    subject,
    html,
  });

  if (!result.success) {
    console.error('[Webhook] Thank-you email failed:', result.error);
    return;
  }

  console.log('[Webhook] Thank-you email sent to:', donationData.email, 'via', result.data?.provider);
}

// Assign the next available kid (lowest shirt number with no buyer yet,
// not departed, not graduated or archived, not reserved for auction) to a
// gift recipient. Stamps shirt_assigned_at + buyer fields on the children
// row and returns the kid so the caller can tag the Donation and render
// the gift email.
//
// Only the gift-sponsorship branch calls this; every other flow is
// stockpile (no assignment at purchase). Returns null if nobody is
// available; the caller degrades gracefully.
async function assignNextShirtChild(
  buyerEmail: string,
  buyerName: string,
  attempt: number = 0
): Promise<{
  recordId: string;
  childId: string;
  displayName: string;
  shirtNumber: number;
  photoUrl?: string;
} | null> {
  try {
    const candidates = await db
      .select()
      .from(children)
      .where(
        and(
          isNotNull(children.shirtNumber),
          isNull(children.shirtAssignedAt),
          isNull(children.departedAt),
          or(isNull(children.reservedForAuction), eq(children.reservedForAuction, false)),
          or(
            isNull(children.status),
            notInArray(sql`lower(${children.status})`, ['graduated', 'archived'])
          )
        )
      )
      .orderBy(asc(children.shirtNumber))
      .limit(1);
    const candidate = candidates[0];
    if (!candidate || candidate.shirtNumber == null) {
      console.warn('[Webhook] No available children to assign for gift sponsorship', { buyerEmail });
      return null;
    }

    // Claim only if still unassigned, so two racing webhook deliveries
    // cannot hand the same kid to two recipients.
    const updated = await db
      .update(children)
      .set({
        shirtAssignedAt: new Date(),
        shirtBuyerEmail: buyerEmail,
        shirtBuyerName: buyerName,
        updatedAt: new Date(),
      })
      .where(and(eq(children.id, candidate.id), isNull(children.shirtAssignedAt)))
      .returning({ id: children.id });
    if (updated.length === 0) {
      if (attempt >= 1) return null;
      console.warn('[Webhook] Gift assignment lost a race for #' + candidate.shirtNumber + ', retrying once');
      return assignNextShirtChild(buyerEmail, buyerName, attempt + 1);
    }

    const displayName =
      candidate.displayName ||
      `${candidate.firstName || 'Child'} ${candidate.lastInitial || ''}`.trim();
    console.log('[Webhook] Assigned shirt #' + candidate.shirtNumber + ' (' + displayName + ') to ' + buyerEmail);

    return {
      recordId: candidate.id,
      childId: candidate.childId,
      displayName,
      shirtNumber: candidate.shirtNumber,
      photoUrl: candidate.profilePhotoUrl || undefined,
    };
  } catch (error) {
    console.error('[Webhook] Error during gift shirt assignment:', error);
    return null;
  }
}

// Send shirt order confirmation email via SendGrid.
//
// Under the May 2026 stockpile model, the buyer's specific number and
// matched child are NOT known at purchase time — Kevin pulls a shirt
// that matches the buyer's color+size from inventory and the number
// on the back of that shirt is what the buyer ends up with. This email
// reflects that: it does not name a child, does not show a number, and
// instructs the buyer to look at the back of the shirt when it arrives,
// then visit beanumber.org/[that number] to meet the child it belongs to.
//
// Portal repeat orders (active sponsors reordering with their existing
// number) still know the number and child upfront. They print at
// Printful with that number, like every other tee. The isPortalRepeat
// branch handles that case.
//
// Shirt+monthly opt-in buyers get an "your monthly is active" block but
// no sponsor code (none generated yet under the stockpile model). The
// sponsor code + portal access activates once Kevin reconciles the
// shipped number into the fulfillment row.
async function sendShirtConfirmationEmail(orderData: ShirtConfirmationData): Promise<void> {
  if (!orderData.email) {
    console.log('[Webhook] No customer email, skipping shirt confirmation email');
    return;
  }

  const fromEmail = getEmailConfig().fromEmail;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';
  const { subject, html } = shirtConfirmationEmail(orderData, siteUrl);

  const result = await sendEmail({
    to: { email: orderData.email, name: orderData.name },
    from: { email: fromEmail, name: 'Kevin at Be A Number' },
    subject,
    html,
  });

  if (!result.success) {
    console.error('[Webhook] Shirt confirmation email failed:', result.error);
    return;
  }

  console.log('[Webhook] Shirt confirmation email sent to:', orderData.email, 'via', result.data?.provider);
}

// ---------------------------------------------------------------------------
// Number Collection merch confirmation
// ---------------------------------------------------------------------------

/**
 * Confirmation email for hoodie / hat / sticker pack purchases from the
 * /[number] sponsor view. The matched child is named here because the
 * buyer is already a verified sponsor of that child — there's nothing
 * to spoil. Tone matches the shirt confirmation: warm, specific, short.
 */
async function sendMerchConfirmationEmail(orderData: {
  email: string;
  name: string;
  merchName: string;
  shirtNumber: string;
  size?: string;
  amount: number;
  childDisplayName?: string;
}): Promise<void> {
  if (!orderData.email) {
    console.log('[Webhook] No buyer email, skipping merch confirmation');
    return;
  }
  const fromEmail = getEmailConfig().fromEmail;
  const firstName = heyName(orderData.name);
  const childLine = orderData.childDisplayName
    ? ` Same number as ${orderData.childDisplayName}'s shirt.`
    : '';
  const sizeLine = orderData.size ? ` (Size ${orderData.size})` : '';

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">
        <p style="margin-top: 0;">Hey ${firstName},</p>
        <p>Your <strong>${orderData.merchName}</strong>${sizeLine} is on the make-bench. I&rsquo;ll press <strong>#${orderData.shirtNumber}</strong> on it by hand and get it in the mail as soon as I can.${childLine}</p>
        <p style="color: #999; font-size: 14px; margin-bottom: 4px;">Your order:</p>
        <p style="font-size: 15px; color: #555; margin-top: 0;">
          ${orderData.merchName}${sizeLine} &middot; #${orderData.shirtNumber}<br>
          <span style="color: #999;">$${orderData.amount.toFixed(2)} &middot; free shipping</span>
        </p>
        <p>Thanks for staying in the relationship.</p>
        <p>Kevin</p>
        <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">
        <p style="font-size: 12px; color: #999; line-height: 1.5;">
          Be A Number, International<br>
          <a href="https://www.beanumber.org" style="color: #D4A843;">beanumber.org</a>
        </p>
      </body>
    </html>
  `;

  const result = await sendEmail({
    to: { email: orderData.email, name: orderData.name },
    from: { email: fromEmail, name: 'Kevin at Be A Number' },
    subject: `Your ${orderData.merchName} is being made (#${orderData.shirtNumber}).`,
    html,
  });
  if (!result.success) {
    console.error('[Webhook] Merch confirmation email failed:', result.error);
    return;
  }
  console.log('[Webhook] Merch confirmation email sent to:', orderData.email);
}

/**
 * Receipt for a Christmas gift. In 2026 the whole fund is designated for
 * clothes and shoes for the kids, so this is a restricted-gift receipt and names
 * the designation (CHRISTMAS.designation). The kid's number only tells
 * the giver which page they gave from.
 */
async function sendChristmasGiftEmail(data: {
  paidAt?: Date;
  email: string;
  name: string;
  amount: number;
  campaignYear: string;
  shirtNumber?: string;
  childFirstName?: string;
  kidsCovered?: string;
  /** Every kid was already covered before this gift, so it goes where the campus needs it most. */
  pastGoal?: boolean;
}): Promise<void> {
  if (!data.email) {
    console.log('[Webhook] No giver email, skipping christmas receipt');
    return;
  }
  const fromEmail = getEmailConfig().fromEmail;
  const firstName = heyName(data.name);
  // kids_covered is empty for a custom gift under one $30 present.
  const kidsLine = data.pastGoal
    ? 'Every kid at Hope Bridge already has their Christmas present, so your gift goes where the campus needs it most.'
    : !data.kidsCovered
      ? 'That goes toward Christmas clothes and shoes for the kids at Hope Bridge.'
      : data.kidsCovered === '1'
        ? 'That buys one kid at Hope Bridge a set of clothes and a pair of shoes for Christmas.'
        : `That buys ${data.kidsCovered} kids at Hope Bridge a set of clothes and a pair of shoes each for Christmas.`;
  const storyLine =
    'Most of these kids come from farming families who have to choose between food and clothes, so this is a real present.';
  const pageLine = data.shirtNumber
    ? ` You gave from #${data.shirtNumber}${data.childFirstName ? ` (${data.childFirstName})` : ''}&rsquo;s page, so that is a good place to watch for them.`
    : '';
  const dateStr = (data.paidAt ?? new Date()).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Detroit' });

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">
        <p style="margin-top: 0;">Hey ${firstName},</p>
        <p>${kidsLine} ${storyLine} We&rsquo;re on the campus over New Year, and the photos of the kids in their new clothes go up on the kids&rsquo; pages.${pageLine}</p>
        <div style="background: #f5f0e8; border: 1px solid #e8e0d4; padding: 16px 20px; margin: 24px 0;">
          <p style="margin: 0; font-size: 22px; font-weight: bold; color: #0d0d0d;">$${data.amount.toFixed(2)}</p>
          <p style="margin: 4px 0 0 0; font-size: 14px; color: #555;">Christmas ${data.campaignYear}, clothes and shoes &middot; ${dateStr}</p>
        </div>
        <p style="font-size: 14px; color: #555;">This is your receipt. Be A Number, International is a 501(c)(3) public charity (EIN 93-1948872). No goods or services were provided in exchange for this gift. ${CHRISTMAS.designation}</p>
        <p>Thank you for this,<br><strong>Kevin</strong></p>
        <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">
        <p style="font-size: 12px; color: #999; line-height: 1.5;">
          Be A Number, International<br>
          <a href="https://www.beanumber.org" style="color: #D4A843;">beanumber.org</a>
        </p>
      </body>
    </html>
  `;

  const result = await sendEmail({
    to: { email: data.email, name: data.name },
    from: { email: fromEmail, name: 'Kevin at Be A Number' },
    subject: `Thank you for the Christmas present.`,
    html,
  });
  if (!result.success) {
    console.error('[Webhook] Christmas receipt email failed:', result.error);
    return;
  }
  console.log('[Webhook] Christmas receipt sent to:', data.email);
}

// ---------------------------------------------------------------------------
// Gift sponsorship emails (memo §11)
// ---------------------------------------------------------------------------

/**
 * Email to the RECIPIENT of a gift sponsorship. They learn for the first
 * time that someone gifted them a child to know. The matched child's
 * number + a link to /children/[number]?gift=true&from=[gifter] does the
 * reveal work.
 */
async function sendGiftCardEmail(data: {
  recipientEmail: string;
  recipientName: string;
  gifterName: string; // may be ''
  giftMessage: string; // may be ''
  shirtNumber: number;
  childDisplayName: string; // for internal-only context; NOT shown in email
}): Promise<void> {
  const fromEmail = getEmailConfig().fromEmail;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';
  const recipientFirst = data.recipientName.trim().split(/\s+/)[0] || 'friend';
  const fromLineRaw = data.gifterName.trim() || 'Someone who knows you';
  const fromLine = escapeHtml(fromLineRaw);
  const meetUrl =
    `${siteUrl}/children/${data.shirtNumber}?gift=true&from=` +
    encodeURIComponent(data.gifterName.trim() || '');

  // The reveal page handles the actual name-and-photo reveal. The email
  // intentionally does NOT name or show the child — that's preserved for
  // the click-through moment. Subject line uses unescaped string since
  // it's not HTML.
  const subject = `${fromLineRaw} sponsored a child in your honor.`;

  const messageBlock = data.giftMessage
    ? `
            <div style="background: #FFF8F0; border-left: 3px solid #D4A843; padding: 14px 18px; margin: 24px 0;">
              <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.15em; color: #D4A843;">
                A note from ${escapeHtml(data.gifterName.trim() || 'them')}
              </p>
              <p style="margin: 0; color: #444; font-style: italic; line-height: 1.6;">
                ${escapeHtml(data.giftMessage)}
              </p>
            </div>`
    : '';

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px; background: #ffffff;">

        <p style="text-align: center; font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.25em; color: #D4A843; margin: 0 0 16px 0;">
          A gift for you
        </p>

        <h1 style="text-align: center; font-size: 28px; font-weight: 600; color: #0d0d0d; margin: 0 0 8px 0; line-height: 1.25;">
          ${fromLine}<br>sponsored a child<br>in your honor.
        </h1>

        <p style="text-align: center; color: #777; margin: 0 0 28px 0; font-size: 15px;">
          A real kid at the campus in Northern Uganda.<br>
          Hey ${escapeHtml(recipientFirst)}, they&rsquo;re waiting for you to meet them.
        </p>

        ${messageBlock}

        <div style="text-align: center; background: #FFF8F0; border: 1px solid #e8e0d4; padding: 24px 20px; margin: 28px 0;">
          <p style="margin: 0 0 8px 0; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.2em; color: #999;">
            Your number
          </p>
          <p style="margin: 0 0 18px 0; font-size: 44px; font-weight: 700; color: #D4A843; letter-spacing: 0.05em; font-family: Georgia, serif;">
            #${data.shirtNumber}
          </p>
          <p style="margin: 0; color: #666; font-size: 14px;">
            That number belongs to a real child at the campus.
          </p>
        </div>

        <p style="text-align: center; margin: 28px 0;">
          <a href="${meetUrl}" style="display: inline-block; background: #D4A843; color: #0d0d0d; font-weight: bold; text-decoration: none; padding: 14px 32px; font-size: 15px; letter-spacing: 0.05em; text-transform: uppercase;">
            Meet them
          </a>
        </p>

        <p style="color: #555; font-size: 15px; line-height: 1.7;">
          The gift supports their first month at the campus: school, breakfast and
          lunch every day, medical care if they need it. The gift was the introduction.
        </p>

        <p style="color: #555; font-size: 15px; line-height: 1.7;">
          If you want to stay with them after that, it&rsquo;s $25 a month and you can stop anytime.
          But there&rsquo;s no obligation. The point of this gift is the introduction; the rest is up to you.
        </p>

        <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 32px 0;">

        <p style="font-size: 12px; color: #999; line-height: 1.5;">
          Be A Number, International<br>
          <a href="https://www.beanumber.org" style="color: #D4A843;">beanumber.org</a> &nbsp;·&nbsp;
          <a href="mailto:Kevin@beanumber.org" style="color: #D4A843;">Kevin@beanumber.org</a>
        </p>
      </body>
    </html>
  `;

  const result = await sendEmail({
    to: { email: data.recipientEmail, name: data.recipientName },
    from: { email: fromEmail, name: 'Kevin at Be A Number' },
    subject,
    html,
  });

  if (!result.success) {
    console.error('[Webhook] Gift card email failed:', result.error);
    return;
  }

  console.log(
    '[Webhook] Gift card email sent to:',
    data.recipientEmail,
    'for #' + data.shirtNumber,
    'via',
    result.data?.provider
  );
}

/**
 * Email to the GIFTER confirming the gift was sent. Receipt-style with
 * tax language; intentionally does not name or photo the recipient's
 * matched child (the reveal belongs to the recipient).
 */
async function sendGifterConfirmationEmail(data: {
  paidAt?: Date;
  gifterEmail: string;
  gifterName: string;
  recipientName: string;
  recipientEmail: string;
  amount: number;
}): Promise<void> {
  const fromEmail = getEmailConfig().fromEmail;
  const firstName = heyName(data.gifterName);
  const subject = `Your gift is on its way to ${data.recipientName}.`;

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px; background: #ffffff;">

        <p style="margin-top: 0;">Hey ${escapeHtml(firstName)},</p>

        <p>
          Your gift sponsorship for <strong>${escapeHtml(data.recipientName)}</strong>
          (${escapeHtml(data.recipientEmail)}) went out. They&rsquo;re getting an email right now
          with the number of the kid they&rsquo;re about to meet, and a link.
        </p>

        <p>
          What happens from here is entirely their call. They can decide to stay with the child
          at $25/month, or they can hold onto the introduction. Either way, your gift supports
          the child&rsquo;s first month at the campus.
        </p>

        <p>
          On behalf of the team at the campus, thank you. This is the kind of gift
          we don&rsquo;t take lightly.
        </p>

        <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 28px 0;">

        <p style="font-size: 13px; color: #888; line-height: 1.6;">
          <strong>Receipt:</strong> $${data.amount.toFixed(2)} on ${(data.paidAt ?? new Date()).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Detroit' })}.<br>
          Tax-deductible to the extent allowed by law. Be A Number, International is a 501(c)(3)
          public charity, EIN 93-1948872. No goods or services were exchanged.
        </p>

        <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 28px 0;">

        <p style="font-size: 12px; color: #999; line-height: 1.5;">
          Be A Number, International<br>
          <a href="https://www.beanumber.org" style="color: #D4A843;">beanumber.org</a> &nbsp;·&nbsp;
          <a href="mailto:Kevin@beanumber.org" style="color: #D4A843;">Kevin@beanumber.org</a>
        </p>
      </body>
    </html>
  `;

  const result = await sendEmail({
    to: { email: data.gifterEmail, name: data.gifterName || data.gifterEmail },
    from: { email: fromEmail, name: 'Kevin at Be A Number' },
    subject,
    html,
  });

  if (!result.success) {
    console.error('[Webhook] Gifter confirmation email failed:', result.error);
    return;
  }

  console.log('[Webhook] Gifter confirmation email sent to:', data.gifterEmail, 'via', result.data?.provider);
}

/** Minimal HTML escape for user-supplied gift message + names. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Sponsor code minting lives in @/lib/sponsor-codes as
// generateUniqueSponsorCode() — DB-checked so we never mint a code
// that collides with an existing sponsorships row.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Fetch the kid's row to enrich the sponsorship with display data.
// child_record_id on the checkout metadata is the children.id uuid.
// Sessions minted before the Postgres cutover carried the Airtable
// record id instead; those resolve through the airtable_id column so
// an in-flight old session still completes.
async function fetchChildRecord(childRecordId: string) {
  try {
    if (UUID_RE.test(childRecordId)) {
      const byId = await getChildByRecordId(childRecordId);
      if (byId) return byId;
    }
    const rows = await db
      .select()
      .from(children)
      .where(eq(children.airtableId, childRecordId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('[WH] Failed to fetch child row:', error);
    return null;
  }
}

// Create a new Sponsorship record linked to Child and Donor
async function createSponsorshipRecord(data: {
  childId: string;
  childDisplayName: string;
  sponsorEmail: string;
  sponsorName?: string;
  subscriptionId?: string | null;
  monthlyAmount?: number;
  // When true, set ChildRevealedAt to now so the sponsor portal skips
  // the lockbox view. Use this for sponsors who came in via a child's
  // profile page (they already know who they're supporting). Leave
  // false/undefined for shirt+monthly flow — those sponsors haven't
  // opened the shirt yet, and the reveal is supposed to be gated on
  // the physical moment.
  alreadyRevealed?: boolean;
  // Direct-pay claim: stamp claimed_shirt_number on the new row. The
  // caller has already verified the number isn't claimed by a
  // different email. Null/undefined → no number claim (co-sponsor or
  // legacy flows).
  claimShirtNumber?: number | null;
}): Promise<{ recordId: string; sponsorCode: string }> {
  const sponsorCode = await generateUniqueSponsorCode();
  const today = todayInMichigan();

  // Idempotent on sponsor_code (uniquely indexed): a webhook retry
  // won't duplicate.
  const mirrored = await mirrorToPostgres(
    `sponsorship ${sponsorCode}`,
    () =>
      mirrorSponsorship({
        sponsorCode,
        sponsorEmail: data.sponsorEmail,
        sponsorName: data.sponsorName ?? null,
        monthlyAmount: data.monthlyAmount ?? 25,
        childLegacyId: data.childId,
        childDisplayName: data.childDisplayName,
        stripeSubscriptionId: data.subscriptionId ?? null,
        // The UTC day, on purpose: the claim writers stamp the UTC day too,
        // and the Stay rule in stay-for-number.ts compares the two.
        sponsorshipStartDate: utcDay(),
        revealedNow: !!data.alreadyRevealed,
        claimShirtNumber: data.claimShirtNumber ?? null,
      })
  );
  console.log('[WH] sponsorship mirrored to Postgres:', sponsorCode);

  return { recordId: (mirrored as { id?: string } | undefined)?.id ?? '', sponsorCode };
}

/**
 * Create a Sponsorship record for a cart+monthly checkout completion,
 * with NO Children link (per core_model.md §0 — no matching, ever).
 * The sponsor is a sponsor the second they pay. The kid associated with
 * any shirt they receive is derived from cycle math at display time,
 * not from this row.
 */
async function createSponsorshipFromCartCheckout(data: {
  sponsorCode: string;
  sponsorEmail: string;
  sponsorName?: string;
  monthlyAmount: number;
  stripeSubscriptionId: string;
  sponsorshipStartDate: string;
}): Promise<{ recordId: string }> {
  // No child link (core_model.md §0). Idempotent on sponsor_code.
  const mirrored = await mirrorToPostgres(
    `cart sponsorship ${data.sponsorCode}`,
    () =>
      mirrorSponsorship({
        sponsorCode: data.sponsorCode,
        sponsorEmail: data.sponsorEmail,
        sponsorName: data.sponsorName ?? null,
        monthlyAmount: data.monthlyAmount,
        childLegacyId: null,
        stripeSubscriptionId: data.stripeSubscriptionId,
        sponsorshipStartDate: data.sponsorshipStartDate,
        revealedNow: false,
      })
  );
  console.log('[WH] cart sponsorship mirrored to Postgres:', data.sponsorCode);

  return { recordId: (mirrored as { id?: string } | undefined)?.id ?? '' };
}

// Send sponsor welcome email with sponsor code
async function sendSponsorWelcomeEmail(data: {
  email: string;
  name: string;
  childDisplayName: string;
  sponsorCode: string;
  amount: number;
  shirtNumber?: number | null;
}): Promise<void> {
  if (!data.email) {
    console.log('[Webhook] No customer email, skipping sponsor welcome email');
    return;
  }

  const fromEmail = getEmailConfig().fromEmail;
  const firstName = heyName(data.name);
  // The kid is referred to by first name in the Surface 13 paragraph below;
  // "Aaron Ouma Joseph's classroom" reads stiff, "Aaron's classroom" reads
  // human. Display name stays for the formal references elsewhere.
  const childFirstName = (data.childDisplayName || '').split(/\s+/)[0] || data.childDisplayName;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';
  // The kid's page is the sponsor's home base. No sponsor code shown \u2014
  // the browser remembers them via cookie, and the page itself has a
  // "send me a link back in" recovery if they're ever on a new device.
  // The link signs them in on the way (2026-12-09): a sponsor who paid
  // without being signed in used to land on their kid's page as a
  // stranger and get asked for the $25 again. Their inbox is the proof
  // the address is theirs. Falls back to the plain page link.
  const childUrl = typeof data.shirtNumber === 'number'
    ? signedKidPageUrl(siteUrl, data.sponsorCode, data.shirtNumber) ?? `${siteUrl}/children/${data.shirtNumber}`
    : siteUrl;
  const childUrlLabel = typeof data.shirtNumber === 'number'
    ? `beanumber.org/${data.shirtNumber}`
    : 'beanumber.org';

  const html = `
          <!DOCTYPE html>
          <html>
            <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
            <body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">
              <p style="margin-top: 0;">Hey ${firstName},</p>

              <p>You're officially sponsoring <strong>${data.childDisplayName}</strong>. Your $${data.amount.toFixed(2)}/month supports the campus where they go to school, eat two meals a day, and get medical care.</p>

              <p><strong>Here&rsquo;s what you unlocked:</strong> you get a penpal, monthly photos, report cards, and campus updates. $25/month. ${childFirstName} is your penpal.</p>

              <p>One thing happens fast on the other side of this. The minute you clicked the button, a note went to the team at the campus. Tomorrow morning over there, since they are hours ahead of us, the team is going to tell ${childFirstName} they have a sponsor. They don&rsquo;t know your name yet, and they&rsquo;re going to ask.</p>

              <p style="background: #FFF8F0; border-left: 3px solid #D4A843; padding: 16px 20px; margin: 24px 0;"><strong>Reply to this email with your first penpal note for ${childFirstName}.</strong> A sentence or two is plenty. We&rsquo;ll pass it on.</p>

              <p><strong>${data.childDisplayName}'s page is at <a href="${childUrl}" style="color: #D4A843;">${childUrlLabel}</a>.</strong> Bookmark it. That's where photos, updates, and penpal letters from the campus will show up over the year, and where you can pick up gear with their number on it. Your browser will remember you, so most of the time you'll land on your page when you visit.</p>

              <p>Here's what else to expect: a monthly newsletter from the campus in Gulu and a year-end report card. You'll get an email each time your penpal writes back or something new lands on their page.</p>

              <p>If you ever want to write to ${childFirstName}, visit, change your monthly, or ask anything at all, reply here. I read every one.</p>

              <p>Thanks for being in their corner,<br>
              <strong>Kevin</strong></p>

              <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">

              <p style="font-size: 12px; color: #999; line-height: 1.5;">
                Be A Number, International<br>
                <a href="https://www.beanumber.org" style="color: #D4A843;">beanumber.org</a> \u00b7
                <a href="mailto:Kevin@beanumber.org" style="color: #D4A843;">Kevin@beanumber.org</a><br>
                Tax-deductible under 501(c)(3) \u00b7 EIN: 93-1948872
              </p>
            </body>
          </html>
        `;

  const result = await sendEmail({
    to: { email: data.email, name: data.name },
    from: { email: fromEmail, name: 'Kevin at Be A Number' },
    subject: `You're sponsoring ${data.childDisplayName}.`,
    html,
  });

  if (!result.success) {
    console.error('[Webhook] Sponsor welcome email failed:', result.error);
    return;
  }

  console.log('[Webhook] Sponsor welcome email sent to:', data.email, 'via', result.data?.provider);
}

// ────────────────────────────────────────────────────────────────────────────
// Admin order notification — ping Kevin whenever money lands.
//
// Fires once per completed checkout alongside whatever customer-facing email
// already goes out. Sends a rich HTML summary to ADMIN_NOTIFY_EMAIL
// (default: kevin@beanumber.org) with customer name/email, order details,
// amount, and a Stripe session link.
//
// Best-effort. Any failure is logged but does NOT fail the webhook;
// order records + customer emails must still go through.
// ────────────────────────────────────────────────────────────────────────────
async function sendAdminOrderNotification(data: {
  // One of 'Shirt', 'Shirt + Monthly', 'Sponsorship', 'Donation'
  kind: 'Shirt' | 'Shirt + Monthly' | 'Sponsorship' | 'Donation';
  customerName: string;
  customerEmail: string;
  amount: number;
  isRecurring: boolean;
  // Shirt-specific
  shirtName?: string;
  shirtColor?: string;
  shirtSize?: string;
  // Sponsorship-specific
  childDisplayName?: string;
  shirtNumber?: number;
  sponsorCode?: string;
  // For building the inspector link
  stripeSessionId?: string;
  // One line per piece: who makes it and whether Printful has it
  // (adminMakerLine). Left out for sponsorships and donations.
  makerLines?: string[];
}): Promise<void> {
  const fromEmail = getEmailConfig().fromEmail;
  const adminEmail = process.env.ADMIN_NOTIFY_EMAIL || 'kevin@beanumber.org';
  const escLine = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const amountStr = `$${data.amount.toFixed(2)}`;
  const recurringTag = data.isRecurring ? '/mo' : '';

  const shortLine = (() => {
    switch (data.kind) {
      case 'Shirt':
        return `${data.customerName} ordered ${data.shirtName} (${data.shirtColor}, ${data.shirtSize}) - ${amountStr}`;
      case 'Shirt + Monthly':
        return `${data.customerName} ordered ${data.shirtName} + sponsoring${data.childDisplayName ? ` ${data.childDisplayName}` : ''} - ${amountStr}/mo`;
      case 'Sponsorship':
        return `${data.customerName} sponsoring${data.childDisplayName ? ` ${data.childDisplayName}` : ''} - ${amountStr}/mo`;
      case 'Donation':
        return `${data.customerName} donated ${amountStr}${recurringTag}`;
    }
  })();

  const stripeLink = data.stripeSessionId
    ? `https://dashboard.stripe.com/payments/${data.stripeSessionId}`
    : '';

  // Rich HTML for the inbox copy. Kept compact and scannable — this email
  // is a ping, not a report.
  const detailsRows: string[] = [
    `<tr><td style="padding: 6px 12px 6px 0; color: #999; font-size: 13px;">Customer</td><td style="padding: 6px 0; font-size: 14px;"><strong>${data.customerName}</strong><br><a href="mailto:${data.customerEmail}" style="color: #D4A843;">${data.customerEmail}</a></td></tr>`,
    `<tr><td style="padding: 6px 12px 6px 0; color: #999; font-size: 13px;">Amount</td><td style="padding: 6px 0; font-size: 14px;"><strong>${amountStr}${recurringTag}</strong></td></tr>`,
    `<tr><td style="padding: 6px 12px 6px 0; color: #999; font-size: 13px;">Type</td><td style="padding: 6px 0; font-size: 14px;">${data.kind}</td></tr>`,
  ];
  if (data.shirtName) {
    detailsRows.push(
      `<tr><td style="padding: 6px 12px 6px 0; color: #999; font-size: 13px;">Shirt</td><td style="padding: 6px 0; font-size: 14px;">${data.shirtName} &middot; ${data.shirtColor} &middot; ${data.shirtSize}</td></tr>`
    );
  }
  if (data.childDisplayName) {
    const numStr = data.shirtNumber ? `#${data.shirtNumber} ` : '';
    detailsRows.push(
      `<tr><td style="padding: 6px 12px 6px 0; color: #999; font-size: 13px;">Child</td><td style="padding: 6px 0; font-size: 14px;">${numStr}${data.childDisplayName}</td></tr>`
    );
  }
  if (data.makerLines && data.makerLines.length > 0) {
    detailsRows.push(
      `<tr><td style="padding: 6px 12px 6px 0; color: #999; font-size: 13px; vertical-align: top;">Made by</td><td style="padding: 6px 0; font-size: 14px;">${data.makerLines.map(l => (l.includes(': NOT ') ? `<strong style="color: #c0392b;">${escLine(l)}</strong>` : escLine(l))).join('<br>')}</td></tr>`
    );
  }
  if (data.sponsorCode) {
    detailsRows.push(
      `<tr><td style="padding: 6px 12px 6px 0; color: #999; font-size: 13px;">Sponsor code</td><td style="padding: 6px 0; font-size: 14px; font-family: monospace;">${data.sponsorCode}</td></tr>`
    );
  }

  const html = `
    <!DOCTYPE html>
    <html>
      <head><meta charset="utf-8"></head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 24px 20px; color: #111;">
        <p style="margin-top: 0; color: #D4A843; font-weight: bold; font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase;">New ${data.kind} order</p>
        <h2 style="margin: 4px 0 20px 0; font-size: 18px; color: #0d0d0d;">${shortLine}</h2>
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          ${detailsRows.join('\n          ')}
        </table>
        ${
          stripeLink
            ? `<p style="margin-top: 24px;"><a href="${stripeLink}" style="display: inline-block; background: #0d0d0d; color: #D4A843; padding: 10px 18px; text-decoration: none; font-size: 13px; font-weight: bold; letter-spacing: 0.05em;">View in Stripe</a></p>`
            : ''
        }
      </body>
    </html>
  `;

  // Send admin email notification. Best-effort — any failure is logged
  // but does NOT fail the webhook.
  try {
    const from = { email: fromEmail, name: 'BAN Orders' };

    const adminResult = await sendEmail({
      to: { email: adminEmail },
      from,
      subject: shortLine,
      html,
      text: `New ${data.kind.toLowerCase()}: ${shortLine}${data.makerLines?.length ? `\n${data.makerLines.join('\n')}` : ''}`,
    });

    if (!adminResult.success) {
      console.error('[Webhook] Admin notification email failed:', adminResult.error);
    }

    console.log('[Webhook] Admin notification sent:', {
      kind: data.kind,
      admin: adminEmail,
      adminProvider: adminResult.data?.provider,
    });
  } catch (error) {
    console.error('[Webhook] Admin notification failed (non-fatal):', error);
  }
}

/**
 * Zero-touch shipping refund for the legacy free-shirt program.
 *
 * When a checkout uses a promotion code whose coupon carries the
 * lookup_key 'legacy_sponsor_free_shirt_v1' (created by
 * scripts/legacy-sponsor-free-shirt.ts), the shirt line item is 100% off
 * but shipping ($5) remains. This helper detects that scenario and
 * refunds the shipping amount from the payment intent so the recipient
 * pays $0 net.
 *
 * Idempotent — uses a deterministic Stripe idempotency key derived from
 * the session ID, so webhook retries and duplicate deliveries won't
 * refund twice.
 *
 * Non-fatal — any error is logged and swallowed so the main checkout
 * flow continues unaffected.
 */
async function refundLegacyShippingIfApplicable(
  session: Stripe.Checkout.Session,
  stripe: Stripe
): Promise<void> {
  try {
    // Only payment-mode sessions have shipping; subscription mode has none.
    if (session.mode !== 'payment') return;

    // The applied promotion codes ride on session.discounts. Fast-exit
    // when no discounts were applied — most sessions have none.
    const discounts = session.discounts || [];
    if (discounts.length === 0) return;

    // Look up each applied promotion code and check the coupon's
    // lookup_key metadata. As soon as we find a legacy-program coupon,
    // trigger the refund path.
    let isLegacyCoupon = false;
    for (const d of discounts) {
      const promoCodeId =
        typeof d.promotion_code === 'string'
          ? d.promotion_code
          : d.promotion_code?.id;
      if (!promoCodeId) continue;
      // Stripe SDK v20 nests the coupon under `promotion.coupon` (was
      // top-level `coupon` in v19 and earlier). The API sometimes still
      // returns the legacy shape for backwards compatibility, so we
      // check both locations and use whichever is populated. Expanding
      // both paths is safe — Stripe ignores unknown expand entries.
      const pc = (await stripe.promotionCodes.retrieve(promoCodeId, {
        expand: ['promotion.coupon', 'coupon'],
      })) as Stripe.PromotionCode & {
        coupon?: string | Stripe.Coupon | null;
      };
      const coupon = pc.promotion?.coupon ?? pc.coupon;
      // Belt-and-suspenders null guard: typeof null === 'object' in JS,
      // so a bare typeof check isn't safe. The promotion code should
      // always have a coupon in practice — this just prevents an
      // exception if Stripe ever returns an unexpected shape.
      if (
        coupon &&
        typeof coupon === 'object' &&
        coupon.metadata?.lookup_key === 'legacy_sponsor_free_shirt_v1'
      ) {
        isLegacyCoupon = true;
        break;
      }
    }
    if (!isLegacyCoupon) return;

    // Nothing to refund if shipping was already $0 (e.g. someone chose
    // a free-shipping option manually).
    const shippingAmount = session.shipping_cost?.amount_total || 0;
    if (shippingAmount <= 0) return;

    const paymentIntentId =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id;
    if (!paymentIntentId) return;

    // Deterministic idempotency key — Stripe will return the SAME refund
    // if this key is reused, so webhook retries won't double-refund.
    const idempotencyKey = `legacy_ship_refund_${session.id}`;

    const refund = await stripe.refunds.create(
      {
        payment_intent: paymentIntentId,
        amount: shippingAmount,
        reason: 'requested_by_customer',
        metadata: {
          legacy_shipping_refund: 'true',
          session_id: session.id,
          program: 'legacy_sponsor_free_shirt_v1',
        },
      },
      { idempotencyKey }
    );
    console.log(
      `[WH] Legacy shipping refund issued: ${refund.id} for $${
        shippingAmount / 100
      } on session ${session.id}`
    );
  } catch (err) {
    // Non-fatal — main checkout flow continues. Kevin will still see
    // the completed order; the $5 shipping refund can be issued
    // manually if this failed.
    console.error(
      '[WH] Legacy shipping refund failed (non-fatal):',
      err instanceof Error ? err.message : String(err)
    );
  }
}

/**
 * The $25 a month, added from the confirmation page after a paid order
 * (/api/shirts/add-stay; the rules are in src/lib/stay-upgrade.ts).
 *
 * It does what the cart's PATH A does for a monthly chosen at checkout:
 * one Sponsorship row with no kid on it (core_model.md §0, no matching),
 * carrying the subscription Stripe made. Then it marks the paid order's
 * rows the way the cart would have, and moves the buyer onto the cart
 * monthly follow-up emails.
 *
 * No donation row: nothing is charged today (the first $25 is 30 days
 * out and arrives as an invoice). So the retry guard is the
 * subscription id, not the donations table: one subscription, one
 * Sponsorship row. The row marks and the email move are safe to run
 * twice, and Kevin's note goes out only when the row was made.
 *
 * Nothing is sent to Printful. An order already handed to them keeps
 * the slip it was sent with; our row's notes are what change, and the
 * shipped email reads those.
 */
async function handleStayUpgradeCompleted(
  session: Stripe.Checkout.Session,
  stripe: Stripe,
  payer: { email: string; name: string }
): Promise<void> {
  const shirtSessionId = session.metadata?.[STAY_UPGRADE_SESSION_KEY] || '';
  const subscriptionId =
    (typeof session.subscription === 'string' ? session.subscription : session.subscription?.id) || null;
  const customerId =
    (typeof session.customer === 'string' ? session.customer : session.customer?.id) || null;
  const today = todayInMichigan();
  const name = payer.name;

  // The checkout ran on the order's existing Stripe customer, so the
  // email is theirs. If the session came back without it, ask Stripe.
  let email = payer.email;
  if (!email && customerId) {
    try {
      const customer = await stripe.customers.retrieve(customerId);
      if (!('deleted' in customer && customer.deleted)) email = (customer as Stripe.Customer).email || '';
    } catch (e) {
      console.warn('[WH] stay upgrade: customer lookup failed:', e);
    }
  }

  const tellKevin = (subject: string, html: string) =>
    sendEmail({ to: { email: 'kevin@beanumber.org', name: 'Kevin' }, subject, html })
      .catch(e => console.error('[WH] stay upgrade: email to Kevin failed:', e));
  const who = `<p><strong>Buyer:</strong> ${name || 'unknown'} (${email || 'no email'})<br/>
<strong>Paid order:</strong> ${shirtSessionId || 'unknown'}<br/>
<strong>Monthly checkout:</strong> ${session.id}<br/>
<strong>Subscription:</strong> ${subscriptionId || 'none'}</p>`;

  console.log('[WH] S2: stay upgrade, order=' + shirtSessionId + ', sub=' + subscriptionId);

  if (!subscriptionId || !email) {
    console.error('[WH] Stay upgrade completed without a subscription or an email. Session: ' + session.id);
    await tellKevin(
      'Monthly added after checkout needs manual setup',
      `<p>A buyer said yes to the $25 a month on the confirmation page, but the completed checkout came back without ${!subscriptionId ? 'a Stripe subscription' : 'an email'}, so no sponsorship row was written.</p>${who}
<p>Check the customer in Stripe and set the sponsorship up by hand.</p>`
    );
    return;
  }

  // 1. The Sponsorship row. Stripe retries: one subscription, one row.
  let created = false;
  let sponsorCode = '';
  const existing = await getSponsorshipByStripeSubscriptionId(subscriptionId);
  if (existing) {
    console.log('[WH] Stay upgrade: sponsorship already exists for sub ' + subscriptionId + ', not writing a second.');
  } else {
    try {
      sponsorCode = await generateUniqueSponsorCode();
      const { recordId } = await createSponsorshipFromCartCheckout({
        sponsorCode,
        sponsorEmail: email,
        sponsorName: name,
        monthlyAmount: SHIRT_PRICE,
        stripeSubscriptionId: subscriptionId,
        // The UTC day, on purpose: the claim writers stamp the UTC day too,
        // and the Stay rule in stay-for-number.ts compares the two.
        sponsorshipStartDate: utcDay(),
      });
      // The Postgres bridge logs a failed write and returns nothing.
      if (!recordId) throw new Error('the sponsorship row was not written');
      created = true;
      console.log('[WH] Created stay-upgrade Sponsorship row, code=' + sponsorCode + ', sub=' + subscriptionId);
    } catch (err: any) {
      console.error('[WH] Stay upgrade Sponsorship row create failed:', String(err?.message || err).slice(0, 200));
      await tellKevin(
        'Stay upgrade Sponsorship row failed to create (sub exists in Stripe)',
        `<p>A buyer added the $25 a month after checkout and the Stripe subscription was created, but the sponsorship row failed to write.</p>${who}
<p><strong>Error:</strong> ${err?.message || String(err)}</p>
<p>Create the Sponsorship row manually with SponsorEmail=${email}, StripeSubscriptionID=${subscriptionId}, Status=Active, MonthlyAmount=${SHIRT_PRICE}.</p>`
      );
    }
  }

  // 2. Mark the paid order's rows as a cart monthly would have been
  //    (which rows: stayUpgradeNoteUpdates). Already-marked rows are
  //    left out, so a retry writes nothing.
  let marked = 0;
  let rowCount = 0;
  if (shirtSessionId) {
    try {
      const rows = await db
        .select({
          id: fulfillments.id,
          itemIndex: fulfillments.itemIndex,
          productId: fulfillments.productId,
          source: fulfillments.fulfillmentSource,
          notes: fulfillments.notes,
        })
        .from(fulfillments)
        .where(eq(fulfillments.stripeSessionId, shirtSessionId));
      rowCount = rows.length;
      for (const u of stayUpgradeNoteUpdates(rows)) {
        await db.update(fulfillments).set({ notes: u.notes, updatedAt: new Date() }).where(eq(fulfillments.id, u.id));
        marked++;
      }
      console.log(`[WH] Stay upgrade: marked ${marked} of ${rowCount} fulfillment row(s) for ${shirtSessionId}`);
    } catch (err: any) {
      console.error('[WH] Stay upgrade: marking fulfillment rows failed:', String(err?.message || err).slice(0, 200));
    }
  }

  // 3. Follow-up emails: the cart monthly series, never the kid-page
  //    sponsor one (stayUpgradeDrip). customer.subscription.created
  //    leaves this buyer's series alone so the two cannot fight.
  try {
    const donor = await getDonorByEmail(email);
    const move = stayUpgradeDrip(
      { pipeline: donor?.dripPipeline, stage: donor?.dripStage, nextSend: donor?.dripNextSend },
      today
    );
    if (donor && move) {
      await mirrorToPostgres('stay-upgrade drip', () =>
        mirrorDripFields({
          email,
          dripPipeline: move.pipeline,
          dripStage: move.stage,
          dripNextSend: new Date(`${move.nextSend}T00:00:00Z`),
          // Keep the kid name / number the donor already carries.
          dripChildName: donor.dripChildName ?? null,
          dripShirtNumber: donor.dripShirtNumber ?? null,
        })
      );
      console.log(`[WH] Stay upgrade: ${donor.dripPipeline || 'no series'} -> ${move.pipeline}, stage ${move.stage}, next ${move.nextSend}`);
    }
  } catch (err: any) {
    console.error('[WH] Stay upgrade: drip move failed (non-fatal):', String(err?.message || err).slice(0, 200));
  }

  // 4. Tell Kevin, once.
  if (created) {
    await tellKevin(
      `${name || email} added the $25 a month after checkout`,
      `<p>A buyer who checked out without the monthly said yes on the confirmation page. The first $25 is charged 30 days from today.</p>${who}
<p><strong>Sponsor code:</strong> ${sponsorCode}<br/>
<strong>Order rows marked as monthly:</strong> ${marked} of ${rowCount}</p>
<p>Nothing was changed at Printful. A piece already sent to them keeps the packing slip it was sent with, and the shipped email for a marked row thanks them as a sponsor.</p>`
    );
  }

  console.log('[WH] Stay upgrade complete:', { sessionId: session.id, shirtSessionId, subscriptionId, created, marked });
}

// Handle successful checkout session
/**
 * The UTC day, for sponsorship start dates only. Gifts and receipts use
 * the Michigan day; a start date is compared with the day a number was
 * claimed, which every claim writer stamps in UTC.
 */
function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

async function handleCheckoutSessionCompleted(session: Stripe.Checkout.Session, paidAt: Date = new Date()) {
  console.log('[WH] S0: checkout', session.id, 'mode=' + session.mode, 'type=' + (session.metadata?.order_type || 'donation'));

  // Kick off the zero-touch legacy shipping refund in parallel with the
  // main flow. Detects the coupon on the session and refunds shipping if
  // it matches. Non-blocking through the main body — we await in the
  // finally block below so it lands regardless of which return path
  // fires or whether the main flow throws.
  const stripeClient = await getStripe();
  const shippingRefundPromise = refundLegacyShippingIfApplicable(
    session,
    stripeClient
  );

  try {
    // Extract donor information directly from the session object.
    // The session already contains customer_details (name, email, phone,
    // address) and payment_status — we don't need to make additional Stripe
    // API calls to retrieve the PaymentIntent or Customer objects. Skipping
    // those two calls saves ~1s and keeps us inside the serverless timeout.
    const paymentIntentId = (session.payment_intent as string) || session.id;

    // ── IDEMPOTENCY GUARD ──────────────────────────────────────────────
    // Stripe retries webhook delivery when it doesn't get a 2xx in time.
    // We check the Donations table: if a donation already exists for this
    // payment intent, all critical side effects (child assignment,
    // fulfillment record creation) have already run — they execute BEFORE
    // the donation upsert in every flow.  Emails / drip / notifications
    // are non-fatal and safe to skip on retry.
    //
    // Ask the donations table: if a row exists for this PI, Stripe is
    // retrying and we must not double-process (duplicate admin emails,
    // duplicate drip enrollment, etc.).
    // ────────────────────────────────────────────────────────────────────
    const pgIdempotency = await findDonationByPaymentIntent(paymentIntentId);
    if (pgIdempotency) {
      console.log(
        `[WH] IDEMPOTENCY (pg): donation already exists for PI ${paymentIntentId}, ` +
        `status=${pgIdempotency.paymentStatus}, id=${pgIdempotency.id}. Skipping all side effects.`
      );
      return;
    }


    const email = session.customer_email || session.customer_details?.email || '';
    // Prefer shipping address (collected at checkout for shirt/cart orders)
    // over billing address (customer_details.address), which often only has
    // a postal code. Since the API upgrade Stripe keeps the shipping address
    // under collected_information, not shipping_details: see
    // src/lib/stripe-shipping.ts.
    const shipping = await shippingFromSessionOrStripe(stripeClient, session);

    // Who paid: our own form, then the cardholder name, then the name
    // on the shipping form (src/lib/greeting-name.ts). metadata.donor_name
    // is the donate page's, which used to say "Anonymous" for everyone and
    // beat the real name typed at Stripe; resolveBuyerName skips that word.
    const name = resolveBuyerName({
      typed: (session.metadata?.customer_name || '').trim() || session.metadata?.donor_name,
      cardholder: session.customer_details?.name,
      shipping: shipping.name,
      shipsToSomeoneElse:
        session.metadata?.order_type === 'portal_repeat' ||
        !!giftNoteNotesLine(session.custom_fields?.find(f => f.key === GIFT_NOTE_FIELD)?.text?.value),
    });
    // For Kevin's order email: a gift whose buyer left every name blank.
    const adminName =
      name === 'Anonymous' && shipping.name ? `No name given (ships to ${shipping.name})` : name;
    if (name === 'Anonymous') {
      console.log(
        `[WH] No name resolved from any source for session ${session.id}; recorded as Anonymous.`
      );
    }

    // The $25 a month added after a paid order, from the confirmation
    // page. It has its own handler and returns here, before the donor
    // lookup and every branch below: there is no shipping, no piece and
    // no payment today, and it must never fall through to the standard
    // donation path at the bottom.
    if (session.metadata?.order_type === STAY_UPGRADE_ORDER_TYPE) {
      await handleStayUpgradeCompleted(session, stripeClient, { email, name });
      return;
    }
    const organization = session.custom_fields?.find(f => f.key === 'organization')?.text?.value || '';
    const referralRaw = session.custom_fields?.find(f => f.key === 'referral')?.text?.value || '';
    const phone = session.customer_details?.phone || '';
    const address = shipping.address;
    if (session.shipping_address_collection && !isShippable(address)) {
      console.error(
        `[WH] Shipping address incomplete for session ${session.id} (source=${shipping.source}). ` +
        'The shirt row will show ADDRESS MISSING.'
      );
    }

    // Format address as single string
    const addressString = address
      ? `${address.line1 || ''}${address.line2 ? ', ' + address.line2 : ''}, ${address.city || ''}, ${address.state || ''} ${address.postal_code || ''}, ${address.country || ''}`
      : undefined;

    const stripeCustomerId = session.customer as string || null;
    const amount = session.amount_total ? session.amount_total / 100 : 0;
    const currency = session.currency || 'usd';
    const isRecurring = session.mode === 'subscription';
    const subscriptionId = session.subscription as string | null;
    // The Michigan day, not the server's London day: a gift made on the
    // evening of December 31 belongs to that year on the receipt and in
    // the records.
    // The day the card was charged, not the day this handler ran: Stripe
    // sends the same event again for days when a delivery fails.
    const donationDate = todayInMichigan(paidAt);
    // session.payment_status is 'paid' | 'unpaid' | 'no_payment_required'.
    // For checkout.session.completed, it's always 'paid'.
    const status = session.payment_status === 'paid' ? 'Succeeded' : 'Pending';

    // Step 1: Find or create donor (shared for donations, shirt orders, sponsorships)
    // Branch: Shirt order, Shirt + Monthly, Sponsorship, or standard donation.
    // We determine the branch BEFORE calling findOrCreateDonor so we can
    // parallelize the donor lookup with path-specific work (gift child
    // assignment or child row fetch). This shaves ~1-2s off total time,
    // critical for staying inside the serverless timeout.
    const isShirtOrder = session.metadata?.order_type === 'shirt';
    const isShirtPlusMonthly = session.metadata?.order_type === 'shirt_plus_monthly';
    const isSponsorship = session.metadata?.order_type === 'sponsorship';
    const isCart = session.metadata?.order_type === 'cart';
    // Memo §5: "Shop Your Number" — active sponsor reordering with their
    // existing shirt number, no new child assignment, no new sponsorship.
    const isPortalRepeat = session.metadata?.order_type === 'portal_repeat';
    // Memo §11: Gift sponsorship — gifter pays $25 one-time, recipient
    // gets matched to a child and emailed an intro. Recipient may
    // convert to a $25/mo sponsor from the reveal page.
    const isGiftSponsorship = session.metadata?.order_type === 'gift_sponsorship';
    // Number Collection (Hoodie / Hat / Stickers): active sponsor buying
    // a merch item with their child's number on it. No Sponsorship
    // changes, no drip enrollment, no Fulfillment row — Kevin makes the
    // item by hand from the admin notification email and ships it.
    const isMerchPurchase = session.metadata?.order_type === 'merch_purchase';
    // Christmas at the campus: one-time gift into the Christmas fund
    // (src/lib/christmas.ts), which in 2026 is restricted to clothes
    // and shoes for the kids. The kid's number in metadata is for the receipt
    // and Kevin's email only; the money is not restricted to that kid.
    // No sponsorship change, no drip.
    const isChristmasGift = session.metadata?.order_type === 'christmas_gift';

    const donorArgs = {
      name,
      organization: organization || undefined,
      email,
      phone: phone || undefined,
      address: addressString,
      referral: referralRaw || undefined,
    };

    // Start the donor lookup — every path needs it.
    console.log('[WH] S1: donor lookup starting, email=' + email);
    const donorPromise = findOrCreateDonor(stripeCustomerId, email, donorArgs);

    if (isCart) {
      // --- CART ORDER FLOW ---
      // Multiple shirts in one payment-mode checkout. Each shirt gets its
      // own child assignment. Items with continueMonthly get a deferred
      // Stripe subscription created using the saved payment method.
      const itemsJson = itemsJsonFromMetadata(session.metadata);
      // Legacy sessions (pre-July 2026) carried n and c as separate
      // fields. New sessions omit both — they're derivable from s
      // (shirtId) via the SHIRT_NAMES map below. The type keeps both
      // as optional for the transition window; any in-flight legacy
      // session still parses cleanly and we fall back to item.n/item.c
      // if present.
      let cartItems: Array<{
        i: number;
        s: string;
        n?: string;
        c?: string;
        z: string;
        m: number;
        /** A number the buyer picked (src/lib/custom-numbers.ts). */
        k?: number;
      }> = [];
      try {
        cartItems = JSON.parse(itemsJson);
      } catch (e) {
        console.error('[WH] Failed to parse cart items_json:', e);
      }

      console.log('[WH] S2: cart flow, items=' + cartItems.length);

      const donorId = await donorPromise;
      console.log('[WH] S3: donor resolved for cart, id=' + donorId);

      // All 4 shirt designs are named after their color, so shirtName
      // and shirtColor collapse to the same titlecase string. Kept as
      // separate downstream fields because email templates + admin
      // surfaces still render them as separate columns.
      // Every cart line names a catalog product (src/lib/products.ts).
      // The 2026 tees are one product per colorway, so name and color
      // collapse to the same word; seasonal pieces carry the color in
      // `c`. Unknown ids (a session minted before a product was
      // retired) fall back to the raw id so the row still lands.
      //
      // Stockpile model (May 2026 forward) for in-house tees: no
      // per-item child assignment; Kevin pulls pre-printed shirts from
      // inventory. Printful pieces get their number at order time in
      // submitPrintfulOrder.
      const assignments: Array<{
        itemIndex: number;
        productId: string;
        design: string;
        shirtName: string;
        shirtColor: string;
        shirtSize: string;
        continueMonthly: boolean;
        customNumber: number | null;
        source: 'inhouse' | 'printful';
      }> = cartItems.map(item => {
        const product = getProduct(item.s);
        const singleColor = product && product.colors.length === 1 ? product.colors[0].name : null;
        return {
          itemIndex: item.i,
          productId: item.s,
          design: product?.design ?? 'Number Tee',
          shirtName: item.n ?? product?.name ?? item.s,
          shirtColor: item.c ?? singleColor ?? item.s,
          shirtSize: item.z,
          continueMonthly: item.m === 1,
          customNumber: typeof item.k === 'number' ? item.k : null,
          // A market booth sale is handed over at the booth, so it never
          // goes to Printful, even once the tees do (TEES_VIA_PRINTFUL).
          source: session.metadata?.sold_in_person === 'true' ? 'inhouse' : (product?.fulfillment ?? 'inhouse'),
        };
      });

      // Create Fulfillment records FIRST — before the donation upsert.
      // In-house: Order # and Child Name stay blank; Kevin fills them
      // in when he reconciles which stockpile shirts went out.
      // Printful: the row is handed straight to Printful (non-fatal;
      // a failure leaves it in the admin Printful tab with a Retry).
      // The buyer's gift note, on its own line of every row's notes:
      // the Printful slip prints it, Kevin's prep slip shows it.
      const giftNote = giftNoteNotesLine(session.custom_fields?.find(f => f.key === GIFT_NOTE_FIELD)?.text?.value);
      // A sticker bought with another piece carries that piece's number
      // (src/lib/shared-numbers.ts), so those stickers are placed last,
      // after the piece they follow has its row and its number. The row
      // keeps its cart position in itemIndex either way.
      const leaders = numberLeaders(assignments.map(a => ({ productId: a.productId, printful: a.source === 'printful' })));
      const placeOrder = assignments.map((_, i) => i).sort((x, y) => Number(leaders[x] != null) - Number(leaders[y] != null));
      // What happened to each piece, for Kevin's order email.
      const makerLines: string[] = new Array(assignments.length).fill('');
      for (const i of placeOrder) {
        const a = assignments[i];
        const pieceLabel = [pieceName(a.productId ?? null), a.shirtColor, a.shirtSize].filter(Boolean).join(', ');
        makerLines[i] = adminMakerLine({ piece: pieceLabel, maker: a.source, sent: null });
        // The piece a sticker follows. Its $25 a month is this sticker's
        // too (one number, one kid), so the sticker's slip thanks the
        // sponsor instead of asking them to sponsor.
        const leader = leaders[i] != null ? assignments[leaders[i] as number] : null;
        const monthly = a.continueMonthly || !!leader?.continueMonthly;
        try {
          const rowId = await createFulfillmentRecord({
            design: a.design,
            shirtColor: a.shirtColor,
            shirtSize: a.shirtSize,
            buyerName: name,
            buyerEmail: email,
            address: address || null,
            shipName: shipping.name,
            orderDate: donationDate,
            // MONTHLY_NOTE only when Stripe actually made the subscription:
            // it turns the packing slip into the "already sponsoring" one.
            // A missing sub alerts Kevin below and gets the shirt-only slip.
            notes: `${session.metadata?.sold_in_person === 'true' ? '[Market — handed at booth] ' : ''}${a.source === 'printful' ? `Printful dropship${monthly && session.subscription ? ` ${MONTHLY_NOTE}` : ''}${leader ? sameNumberNote(pieceName(leader.productId)) : ''}` : a.continueMonthly ? HAND_NOTE_MONTHLY : HAND_NOTE}${a.source === 'printful' ? customNumberNotesLine(a.customNumber) : ''}${giftNote}`,
            // Idempotency: session + line-item index. Prevents Stripe
            // webhook retries from double-inserting the same cart row.
            stripeSessionId: session.id,
            itemIndex: i,
            soldInPerson: session.metadata?.sold_in_person === 'true',
            productId: a.productId,
            fulfillmentSource: a.source,
          });
          if (a.source === 'printful' && rowId) {
            const sub = await submitPrintfulOrder(rowId);
            console.log(`[WH] Printful submit for item ${i}:`, sub.ok ? `order ${sub.printfulOrderId} #${sub.shirtNumber}` : `FAILED ${sub.error}`);
            makerLines[i] = adminMakerLine({
              piece: pieceLabel,
              maker: 'printful',
              sent: { ok: sub.ok, status: sub.status, number: sub.shirtNumber != null ? formatShirtNumber(sub.shirtNumber) : null, error: sub.error },
            });
          }
        } catch (err: any) {
          console.error('[WH] Cart fulfillment record failed:', String(err?.message || err).slice(0, 200));
        }
      }

      // Create one donation record for the full cart amount. No child link
      // — matches resolved post-shipment.
      const assignmentNotes = assignments.map(a => {
        const monthlyNote = a.continueMonthly ? ' +monthly' : '';
        const pickedNote = a.customNumber != null ? ` (picked #${a.customNumber})` : '';
        return `${a.shirtName} / ${a.shirtColor} / ${a.shirtSize} -> pending stockpile match${monthlyNote}${pickedNote}`;
      });

      console.log('[WH] S4: upsert donation (cart)');
      const donationId = await upsertDonation(paymentIntentId, {
        sessionId: session.id,
        customerId: stripeCustomerId,
        donorId,
        amount,
        currency,
        donationDate,
        isRecurring: false,
        subscriptionId: null,
        status,
        email,
        name,
        organization: organization || undefined,
        address,
        donationSource: 'Shirt Order',
        notes: `[Cart: ${cartItems.length} shirts, stockpile fulfillment]${session.metadata?.ref_code ? ` [Ref: ${session.metadata.ref_code}]` : ''}${session.metadata?.promo_code ? ` [Promo: ${session.metadata.promo_code} ${session.metadata.promo_percent_off || ''}%]` : ''}\n${assignmentNotes.join('\n')}`,
        // childRecordId intentionally omitted — match resolved post-shipment
      });

      // Cart monthly opt-ins — the Shirt + Stay conversion path through
      // the cart.
      //
      // Two paths exist here for backwards compatibility:
      //
      //   (A) NEW (June 2026 onward): the cart checkout is created in
      //       `mode: 'subscription'` when +monthly is present. Stripe
      //       creates the subscription itself during checkout, so
      //       `session.subscription` is populated on the completed
      //       session. We skip the retroactive subscriptions.create()
      //       call entirely (it would create a duplicate) and just
      //       create the Sponsorship row with the existing sub ID.
      //
      //   (B) OLD (pre-June 2026): cart created in `mode: 'payment'`
      //       with no recurring line items. session.subscription is
      //       null. We retroactively call subscriptions.create() using
      //       the saved payment method. This path silently failed for
      //       4 buyers in June 2026 (see docs/claude/known_gotchas.md).
      //       Path retained only to handle any in-flight sessions
      //       created before the cart-checkout fix shipped.
      //
      // Per `core_model.md` §0: NO MATCHING. Sponsorship rows are
      // created with `Children` link blank, regardless of path. The
      // buyer is a sponsor the second they pay — no waiting on a kid
      // assignment that never happens.
      const monthlyOptIns = assignments.filter(a => a.continueMonthly);
      const existingSubscriptionId =
        (typeof session.subscription === 'string'
          ? session.subscription
          : session.subscription?.id) || null;

      if (monthlyOptIns.length > 0 && existingSubscriptionId) {
        // PATH A: subscription-mode cart. Stripe already made the sub.
        // Create the Sponsorship row with the sub ID, blank Children
        // link. One Sponsorship per cart (even if multiple +monthly
        // items rolled into one sub in subscription mode).
        try {
          const sponsorCode = await generateUniqueSponsorCode();
          const monthlyAmount = SHIRT_PRICE * monthlyOptIns.length;
          const { recordId } = await createSponsorshipFromCartCheckout({
            sponsorCode,
            sponsorEmail: email,
            sponsorName: name,
            monthlyAmount,
            stripeSubscriptionId: existingSubscriptionId,
            // The UTC day, on purpose: see utcDay().
            sponsorshipStartDate: utcDay(),
          });
          // The Postgres bridge logs a failed write and returns nothing, so
          // without this check the alert below never went out.
          if (!recordId) throw new Error('the sponsorship row was not written');
          console.log('[WH] Created cart Sponsorship row, code=' + sponsorCode + ', sub=' + existingSubscriptionId);
        } catch (err: any) {
          console.error('[WH] Cart Sponsorship row create failed:', String(err?.message || err).slice(0, 200));
          await sendEmail({
            to: { email: 'kevin@beanumber.org', name: 'Kevin' },
            subject: 'Cart Sponsorship row failed to create (sub exists in Stripe)',
            html: `<p>A cart+monthly checkout completed and the Stripe subscription was created (${existingSubscriptionId}), but the sponsorship row failed to write.</p>
<p><strong>Buyer:</strong> ${name || 'unknown'} (${email})<br/>
<strong>Session:</strong> ${session.id}<br/>
<strong>Error:</strong> ${err?.message || String(err)}</p>
<p>Create the Sponsorship row manually with SponsorEmail=${email}, StripeSubscriptionID=${existingSubscriptionId}, Status=Active, MonthlyAmount=${SHIRT_PRICE * monthlyOptIns.length}.</p>`,
          }).catch(e => console.error('[WH] Failed to send Sponsorship-create alert:', e));
        }
      } else if (monthlyOptIns.length > 0 && !stripeCustomerId) {
        // CRITICAL: Cart checkout should have set customer_creation:'always'.
        // If we have monthly items but no customer, the saved-payment-method
        // path fails and we can't create deferred subscriptions.
        console.error('[WH] CRITICAL: Cart has ' + monthlyOptIns.length + ' monthly items but NO Stripe customer ID. Subscriptions cannot be created. Session: ' + session.id + ', email: ' + email);
        await sendEmail({
          to: { email: 'kevin@beanumber.org', name: 'Kevin' },
          subject: 'Cart monthly subscription needs manual setup (no Stripe customer)',
          html: `<p>A cart checkout completed with ${monthlyOptIns.length} monthly opt-in(s), but Stripe didn't create a customer record so deferred subscriptions could not be set up.</p>
<p><strong>Buyer:</strong> ${name || 'unknown'} (${email})<br/>
<strong>Session:</strong> ${session.id}</p>
<p>The shirts paid for went through fine. The monthly subscription(s) are NOT active — create them manually in Stripe.</p>`,
        }).catch(e => console.error('[WH] Failed to send subscription-failure alert:', e));
      }
      // OLD PATH (B) — DELETED June 2026.
      //
      // The retroactive subscriptions.create() block that used to live
      // here is gone. It had a quiet bug: it passed `price_data.product_data`
      // to stripe.subscriptions.create(), which that endpoint does not
      // accept (Checkout sessions do; subscriptions do not — they need
      // an existing product ID). The call always errored with
      // "Received unknown parameter: items[0][price_data][product_data]"
      // and the catch block fired sendEmail() to kevin@beanumber.org —
      // which also silently failed, so we got zero visible alerts for
      // four broken cart+monthly checkouts in June 2026.
      //
      // The fix at the architecture level is in /api/create-cart-checkout —
      // any +monthly cart now creates the checkout session in
      // mode:'subscription', so Stripe natively creates the sub during
      // checkout and `session.subscription` is set on completion. PATH A
      // above handles that case. There is no longer any "deferred"
      // subscription creation. If a future cart somehow lands here with
      // monthly items but no session.subscription, the alert below
      // surfaces it so we can fix manually.
      if (monthlyOptIns.length > 0 && !existingSubscriptionId) {
        console.error('[WH] Cart has ' + monthlyOptIns.length + ' monthly items but session.subscription is missing. Session: ' + session.id + ', email: ' + email);
        await sendEmail({
          to: { email: 'kevin@beanumber.org', name: 'Kevin' },
          subject: 'Cart +monthly checkout missing Stripe subscription',
          html: `<p>A cart checkout completed with ${monthlyOptIns.length} monthly opt-in(s), but session.subscription was not populated on completion. The Stripe subscription was not created automatically.</p>
<p><strong>Buyer:</strong> ${name || 'unknown'} (${email})<br/>
<strong>Session:</strong> ${session.id}</p>
<p>Action: look this buyer up in Stripe. If they have no $${SHIRT_PRICE * monthlyOptIns.length} a month subscription, start one there from their saved card, with the first charge 30 days after this order.</p>`,
        }).catch(e => console.error('[WH] Failed to send missing-sub alert:', e));
      }

      // Send one combined confirmation email
      let emailStatus = 'Sent';
      try {
        await sendShirtConfirmationEmail({
          email,
          name,
          shirtName: cartItems.length === 1
            ? assignments[0].shirtName
            : `${cartItems.length} shirts`,
          shirtColor: cartItems.length === 1
            ? assignments[0].shirtColor
            : 'assorted',
          shirtSize: cartItems.length === 1
            ? assignments[0].shirtSize
            : 'assorted',
          amount,
          alreadySponsoring: monthlyOptIns.length > 0,
          printful: assignments.length > 0 && assignments.every(a => a.source === 'printful'),
          piece: pieceName(assignments[0]?.productId ?? null),
          // Where the number is: the same place on every piece, or "on it"
          // for a cart that mixes (a hoodie's back and a mug's side).
          where: new Set(assignments.map(a => numberPlace(a.productId ?? null))).size > 1
            ? 'on it'
            : numberPlace(assignments[0]?.productId ?? null),
          monthlyCount: monthlyOptIns.length,
          // Fewer than the pieces when a sticker shares a number.
          numbers: leaders.filter(l => l == null).length,
          // A tee's name is its color ("Onyx"), so the color is not said twice.
          lines: assignments.map(a => [a.shirtName, a.shirtColor !== a.shirtName ? a.shirtColor : null, a.shirtSize !== 'One size' ? a.shirtSize : null].filter(Boolean).join(' · ')),
        });
      } catch (err) {
        console.error('[WH] Cart confirmation email failed:', err);
        emailStatus = 'Failed';
      }

      // Communication record
      try {
        await createCommunicationRecord({
          email,
          subject: `Your ${cartItems.length} shirt${cartItems.length > 1 ? 's are' : ' is'} being made.`,
          body: `Cart order: ${assignmentNotes.join('; ')}`,
          status: emailStatus,
          stripePaymentIntentId: paymentIntentId,
        });
      } catch (err) {
        console.error('[WH] Cart communication record failed:', err);
      }

      // Admin notification
      try {
        await sendAdminOrderNotification({
          kind: monthlyOptIns.length > 0 ? 'Shirt + Monthly' : 'Shirt',
          customerName: adminName,
          customerEmail: email,
          amount,
          isRecurring: monthlyOptIns.length > 0,
          shirtName: cartItems.length === 1 ? assignments[0].shirtName : `${cartItems.length} shirts`,
          shirtColor: cartItems.length === 1 ? assignments[0].shirtColor : 'assorted',
          shirtSize: cartItems.length === 1 ? assignments[0].shirtSize : 'assorted',
          stripeSessionId: session.id,
          makerLines: makerLines.filter(Boolean),
        });
      } catch (err: any) {
        console.error('[WH] Cart admin notify failed:', String(err?.message || err).slice(0, 200));
      }

      // Drip enrollment — under the stockpile model, names/numbers are
      // blank because no assignment happened. The drip templates branch
      // on whether a child name is set, so they'll render the generic
      // "the child connected to your shirt" copy.
      //
      // Pipeline selection:
      //   - any monthly opt-in    → 'shirt_sponsor' (online + market both)
      //   - shirt-only, online    → 'shirt_nurture' (10-day delay, "in mail")
      //   - shirt-only, in-person → 'shirt_nurture_inperson' (3-day delay,
      //                              "in your hands" stage-0 copy)
      if (donorId) {
        const isMarketCart = session.metadata?.sold_in_person === 'true';
        let pipeline: string;
        let dripDelayDays: number;
        if (monthlyOptIns.length > 0) {
          pipeline = 'shirt_sponsor';
          dripDelayDays = 10;
        } else if (isMarketCart) {
          pipeline = 'shirt_nurture_inperson';
          dripDelayDays = 3;
        } else {
          pipeline = 'shirt_nurture';
          dripDelayDays = 10;
        }
        const dripNextSendDate = new Date(Date.now() + dripDelayDays * 86400000);
        const dripNextSendStr = dripNextSendDate.toISOString().split('T')[0];


        // Enroll in Postgres so the drip cron can find this donor.
        const cartDonorEmail = email;
        if (cartDonorEmail) {
          await mirrorToPostgres('cart-drip-fields', async () => {
            await mirrorDripFields({
              email: cartDonorEmail,
              dripPipeline: pipeline,
              dripStage: 0,
              dripNextSend: dripNextSendDate,
            });
          });
          console.log(`[WH] Cart: enrolled in ${pipeline} drip (no numbers yet), next send ${dripNextSendStr}`);
        }
      }

      console.log('[WH] Cart order complete:', {
        sessionId: session.id,
        items: cartItems.length,
        assigned: 'pending stockpile reconciliation',
        monthlyOptIns: monthlyOptIns.length,
      });

      return { donorId, donationId, assignments };

    } else if (isSponsorship) {
      // --- SPONSORSHIP FLOW ---
      const childRecordId = session.metadata?.child_record_id || '';
      const childIdMeta = session.metadata?.child_id || '';
      const childDisplayNameMeta = session.metadata?.child_display_name || '';
      const referral = session.custom_fields?.find(f => f.key === 'referral')?.text?.value || '';

      console.log('[WH] S2: sponsorship flow, child=' + childRecordId);

      if (!childRecordId) {
        console.error('[Webhook] Sponsorship missing child_record_id in metadata');
      }

      // Parallelize: donor lookup + child row fetch
      const [donorId, childRecord] = await Promise.all([
        donorPromise,
        childRecordId ? fetchChildRecord(childRecordId) : Promise.resolve(null),
      ]);
      const childDisplayName = childRecord?.displayName || childDisplayNameMeta || 'a child';
      const childId = childRecord?.childId || childIdMeta;
      const childShirtNumber =
        typeof childRecord?.shirtNumber === 'number' ? childRecord.shirtNumber : null;

      // Step 2c: Record the first month as a donation tagged as Sponsorship
      console.log('[WH] S3: upsert donation, pi=' + paymentIntentId);
      const donationId = await upsertDonation(paymentIntentId, {
        sessionId: session.id,
        customerId: stripeCustomerId,
        donorId,
        amount,
        currency,
        donationDate,
        isRecurring: true,
        subscriptionId,
        status,
        email,
        name,
        organization: organization || undefined,
        address,
        donationSource: 'Sponsorship',
        notes: `Sponsorship of ${childDisplayName} (${childId || 'no id'})${referral ? ` \u00b7 Heard via: ${referral}` : ''}`,
        childLegacyId: childId || undefined,
      });

      // Direct-pay claim (Kevin, 2026-08-02): when the checkout was
      // started from a /children/[N] page by an anonymous visitor,
      // claim_shirt_number rides the metadata and the email the payer
      // entered at Stripe becomes the claiming identity — no sign-in
      // round-trip before payment. Guard: a number already claimed by
      // a DIFFERENT email is never stolen; the payer still becomes a
      // full co-sponsor of the kid (numbers are exclusive,
      // sponsorships are not). Cycle numbers (>53) pass their
      // synthetic legacy id so co-sponsors of the canonical kid can't
      // false-block the claim.
      let claimShirtNumber: number | null = null;
      const claimNumRaw = parseInt(
        session.metadata?.claim_shirt_number || '',
        10
      );
      if (Number.isFinite(claimNumRaw) && claimNumRaw > 0 && email) {
        try {
          const cycleLegacyId =
            claimNumRaw > CANONICAL_ROSTER_MAX
              ? legacyIdForShirtNumber(claimNumRaw)
              : null;
          const claimedByOther = await isNumberClaimedByOtherEmail(
            claimNumRaw,
            cycleLegacyId,
            email
          );
          if (!claimedByOther) {
            claimShirtNumber = claimNumRaw;
          } else {
            console.log(
              `[WH] S3-claim: #${claimNumRaw} already claimed by another email — ${email} becomes co-sponsor, number untouched`
            );
          }
        } catch (err) {
          // Claim is best-effort — a lookup failure must never block
          // the sponsorship itself. The number can be claimed later
          // via the normal sign-in flow.
          console.error('[WH] S3-claim guard failed (non-fatal):', err);
        }
      }

      // The kid page the checkout began on, when it claimed nothing
      // (a signed-in holder going monthly on their own number).
      const pageNumRaw = parseInt(session.metadata?.page_shirt_number || '', 10);
      const pageShirtNumber = Number.isFinite(pageNumRaw) && pageNumRaw > 0 ? pageNumRaw : null;

      // Step 3c: Create Sponsorship record (bidirectionally linked to Child)
      let sponsorCode = '';
      let sponsorshipRecordId = '';
      if (childRecordId) {
        try {
          const result = await createSponsorshipRecord({
            childId: childId || '',
            childDisplayName,
            claimShirtNumber,
            sponsorEmail: email,
            sponsorName: name,
            subscriptionId,
            monthlyAmount: amount,
            // Regular sponsorship path: the sponsor landed on this
            // child's /children/[n] page and chose to sponsor them,
            // so the reveal has already happened. Don't lock the
            // portal against someone who just met their child on
            // our own site.
            alreadyRevealed: true,
          });
          sponsorCode = result.sponsorCode;
          sponsorshipRecordId = result.recordId;
        } catch (err) {
          console.error('[Webhook] Failed to create sponsorship record:', err);
        }
      }

      // Step 4c: Send sponsor welcome email
      let emailStatus = 'Sent';
      try {
        if (sponsorCode) {
          await sendSponsorWelcomeEmail({
            email,
            name,
            childDisplayName,
            sponsorCode,
            amount,
            // The number the sponsor actually holds: a cycle-number
            // claim (#70) trumps the canonical kid's own number
            // (#48) — the welcome email should name the number on
            // their shirt, not the kid's roster number.
            // A signed-in holder claims nothing at checkout, so their
            // page number rides separately (page_shirt_number).
            shirtNumber: claimShirtNumber ?? pageShirtNumber ?? childShirtNumber,
          });
        }
      } catch (err) {
        console.error('[Webhook] Failed to send sponsor welcome email:', err);
        emailStatus = 'Failed';
      }

      // Step 5c: Communication record
      try {
        await createCommunicationRecord({
          email,
          subject: `You're sponsoring ${childDisplayName}.`,
          body: `Sponsorship welcome. Code: ${sponsorCode || 'N/A'}. Child: ${childDisplayName} (${childId || 'no id'}). $${amount.toFixed(2)}/mo.`,
          status: emailStatus,
          stripePaymentIntentId: paymentIntentId,
        });
      } catch (err) {
        console.error('[Webhook] Failed to create communication record:', err);
      }

      // Step 6c: Ping Kevin (email + SMS gateway) — non-fatal.
      console.log('[WH] S6: admin notify (sponsorship)');
      try {
        await sendAdminOrderNotification({
          kind: 'Sponsorship',
          customerName: name,
          customerEmail: email,
          amount,
          isRecurring: true,
          childDisplayName,
          sponsorCode: sponsorCode || undefined,
          stripeSessionId: session.id,
        });
      } catch (err: any) {
        console.error('[WH] admin notify failed:', String(err?.message || err).slice(0, 200));
      }

      console.log('[Webhook] Successfully processed sponsorship:', {
        sessionId: session.id,
        donorId,
        donationId,
        sponsorshipRecordId,
        sponsorCode,
        childRecordId,
      });

      return { donorId, donationId, sponsorshipRecordId, sponsorCode };
    } else if (isShirtPlusMonthly) {
      // --- SHIRT + MONTHLY SPONSORSHIP FLOW ---
      //
      // Under the May 2026 stockpile model the /shirts page hides the
      // "also sponsor monthly" toggle, so this branch should rarely fire.
      // It still exists as a defensive fallback for in-flight orders, deep
      // links, or session replays. When it does fire we:
      //   - record the Donation (the customer paid; they need a receipt)
      //   - NOT assign a child or create a Sponsorship (no number known yet)
      //   - NOT issue a sponsor code (no Sponsorship to attach it to)
      //   - send the standard shirt confirmation email plus a note that
      //     their monthly is active and portal access comes after shipping
      const shirtName = session.metadata?.shirt_name || 'Unknown';
      const shirtColor = session.metadata?.shirt_color || 'Unknown';
      const shirtSize = session.metadata?.shirt_size || 'Unknown';
      const shirtId = session.metadata?.shirt_id || 'unknown';
      const referral = session.custom_fields?.find(f => f.key === 'referral')?.text?.value || '';

      console.log('[WH] S2: shirt+monthly flow (no assignment), sub=' + subscriptionId);

      const donorId: string = await donorPromise;

      // Step 3: Backfill subscription metadata so retention analytics and
      // future reconciliation can find this subscription. No child yet —
      // Kevin links the child after he ships the shirt and records the
      // number that went out.
      if (subscriptionId) {
        try {
          const stripe = await getStripe();
          const backfillMeta: Record<string, string> = {
            order_type: 'shirt_plus_monthly',
            shirt_id: shirtId,
            shirt_name: shirtName,
            shirt_color: shirtColor,
            shirt_size: shirtSize,
            customer_name: name || '',
            continue_monthly: 'true',
            referring_shirt_session_id: session.id,
            pending_child_match: 'true',
          };
          await stripe.subscriptions.update(subscriptionId, {
            metadata: backfillMeta,
          });
          console.log('[Webhook] Backfilled subscription metadata:', subscriptionId);
        } catch (err) {
          console.error('[Webhook] Failed to backfill subscription metadata:', err);
        }
      }

      // Create Fulfillment record BEFORE the donation upsert.
      // Order # and Child Name stay blank — Kevin fills them in when he
      // reconciles which stockpile shirt was shipped.
      try {
        await createFulfillmentRecord({
          design: 'Number Tee',
          shirtColor,
          shirtSize,
          buyerName: name,
          buyerEmail: email,
          address: address || null,
          orderDate: donationDate,
          notes: `${session.metadata?.sold_in_person === 'true' ? '[Market — handed at booth] ' : ''}Shirt + Monthly — match pending shipment`,
          stripeSessionId: session.id,
          itemIndex: 0,
          soldInPerson: session.metadata?.sold_in_person === 'true',
        });
      } catch (err: any) {
        console.error('[WH] Fulfillment record failed (shirt+monthly):', String(err?.message || err).slice(0, 200));
      }

      // Step 4: Record first month as a Donation. Tagged 'Shirt + Monthly'
      // for revenue-source reports. No child link yet \u2014 Kevin reconciles
      // after shipping.
      const assignmentNote = ' / Number + child match pending shipment (stockpile fulfillment)';
      console.log('[WH] S4: upsert donation (shirt+monthly)');
      const donationId = await upsertDonation(paymentIntentId, {
        sessionId: session.id,
        customerId: stripeCustomerId,
        donorId,
        amount,
        currency,
        donationDate,
        isRecurring: true,
        subscriptionId,
        status,
        email,
        name,
        organization: organization || undefined,
        address,
        donationSource: 'Shirt + Monthly',
        notes: `Shirt+Monthly: ${shirtName} / ${shirtColor} / ${shirtSize}${assignmentNote}${session.metadata?.ref_code ? ` [Ref: ${session.metadata.ref_code}]` : ''}${session.metadata?.promo_code ? ` [Promo: ${session.metadata.promo_code} ${session.metadata.promo_percent_off || ''}%]` : ''}${referral ? ` \u00b7 Heard via: ${referral}` : ''}`,
        // childRecordId intentionally omitted \u2014 match resolved post-shipment
      });

      // Step 5: Sponsorship record creation deferred under the stockpile
      // model. We can't link a sponsor to a child we haven't matched yet.
      // Kevin creates the Sponsorship row + issues the sponsor code manually
      // after shipping. The buyer's monthly is active in Stripe and tracked
      // on the Donation, just without portal access until reconciliation.

      // Step 6: Send shirt confirmation email. alreadySponsoring=true so the
      // email includes the "monthly is active" block — but with no sponsor
      // code (none generated yet). The reveal block stays generic.
      let emailStatus = 'Sent';
      try {
        await sendShirtConfirmationEmail({
          email,
          name,
          shirtName,
          shirtColor,
          shirtSize,
          amount,
          alreadySponsoring: true,
        });
      } catch (err) {
        console.error('[Webhook] Failed to send shirt+monthly welcome email:', err);
        emailStatus = 'Failed';
      }

      // Step 7: Communication record
      try {
        await createCommunicationRecord({
          email,
          subject: 'Your shirt + monthly sponsorship is confirmed.',
          body: `Shirt+Monthly (stockpile, match pending): ${shirtName} (${shirtColor}, ${shirtSize}) / $${amount.toFixed(2)}/mo`,
          status: emailStatus,
          stripePaymentIntentId: paymentIntentId,
        });
      } catch (err) {
        console.error('[Webhook] Failed to create communication record (shirt+monthly):', err);
      }

      // Step 8: Ping Kevin (email + SMS gateway) — non-fatal.
      console.log('[WH] S8: admin notify (shirt+monthly)');
      try {
        await sendAdminOrderNotification({
          kind: 'Shirt + Monthly',
          customerName: name,
          customerEmail: email,
          amount,
          isRecurring: true,
          shirtName,
          shirtColor,
          shirtSize,
          stripeSessionId: session.id,
        });
      } catch (err: any) {
        console.error('[WH] admin notify failed:', String(err?.message || err).slice(0, 200));
      }

      // Step 9: Enroll into shirt_sponsor drip with no specific child/number.
      // The drip templates already branch on whether a child name is set, so
      // they'll render the generic "the child connected to your shirt" copy.
      if (email) {
        await mirrorToPostgres('shirt-sponsor-drip-fields', async () => {
          await mirrorDripFields({
            email,
            dripPipeline: 'shirt_sponsor',
            dripStage: 0,
            // Drip kicks off 10 days from enrollment. See shirt-only
            // branch for rationale.
            dripNextSend: new Date(Date.now() + 10 * 86400000),
          });
        });
        console.log('[WH] Enrolled in shirt_sponsor drip (no number yet)');
      }

      console.log('[Webhook] Successfully processed shirt + monthly:', {
        sessionId: session.id,
        donorId,
        donationId,
        shirt: `${shirtName} / ${shirtColor} / ${shirtSize}`,
        assigned: 'pending stockpile reconciliation',
      });

      return { donorId, donationId };

    } else if (isShirtOrder) {
      // --- SHIRT ORDER FLOW ---
      //
      // Stockpile model (May 2026 forward): we no longer assign a child or
      // shirt number at purchase time. Kevin pulls a pre-printed shirt that
      // matches the buyer's color+size from inventory, then reconciles the
      // shipped number into Fulfillment when the package goes out. The
      // buyer discovers their match by looking at the back of the shirt
      // when it arrives and visiting beanumber.org/[number].
      //
      // Everything below still happens — Fulfillment row, Donation, drip
      // enrollment, email — they just no longer carry a number or child.
      const shirtName = session.metadata?.shirt_name || 'Unknown';
      const shirtColor = session.metadata?.shirt_color || 'Unknown';
      const shirtSize = session.metadata?.shirt_size || 'Unknown';
      const shirtId = session.metadata?.shirt_id || 'unknown';

      console.log('[WH] S2: shirt-only flow (no assignment), shirt=' + shirtName);

      const donorId: string = await donorPromise;

      // Create Fulfillment record BEFORE the donation upsert.
      // The idempotency guard checks for an existing donation — if fulfillment
      // runs after the donation, a Stripe retry can skip it permanently.
      // Order # and Child Name stay blank; Kevin fills in the number that
      // physically shipped when he reconciles in the admin queue.
      try {
        await createFulfillmentRecord({
          design: 'Number Tee',  // 2026 lineup: every shirt is the same design (4 colorways)
          shirtColor,
          shirtSize,
          buyerName: name,
          buyerEmail: email,
          address: address || null,
          orderDate: donationDate,
          notes: session.metadata?.sold_in_person === 'true' ? '[Market — handed at booth]' : undefined,
          stripeSessionId: session.id,
          itemIndex: 0,
          soldInPerson: session.metadata?.sold_in_person === 'true',
        });
      } catch (err: any) {
        console.error('[WH] Fulfillment record failed (shirt-only):', String(err?.message || err).slice(0, 200));
      }

      // Step 3a: Create donation record tagged as shirt order. No child link
      // yet — that gets resolved manually when the shirt ships and the
      // buyer's number is known. Notes flag the order so Kevin can find
      // unreconciled shipments later.
      const assignmentNote = ' / Number assigned at shipment (stockpile fulfillment)';
      console.log('[WH] S3: upsert donation (shirt-only)');
      const donationId = await upsertDonation(paymentIntentId, {
        sessionId: session.id,
        customerId: stripeCustomerId,
        donorId,
        amount,
        currency,
        donationDate,
        isRecurring: false,
        subscriptionId: null,
        status,
        email,
        name,
        organization: organization || undefined,
        address,
        donationSource: 'Shirt Order',
        notes: `Shirt: ${shirtName} / ${shirtColor} / ${shirtSize}${assignmentNote}${session.metadata?.ref_code ? ` [Ref: ${session.metadata.ref_code}]` : ''}${session.metadata?.promo_code ? ` [Promo: ${session.metadata.promo_code} ${session.metadata.promo_percent_off || ''}%]` : ''}`,
        // childRecordId intentionally omitted — match not yet known
      });

      // Step 4a: Send shirt confirmation email. Generic copy — no number,
      // no child name. The match is revealed when the physical shirt
      // arrives and the buyer enters their number at beanumber.org.
      let emailStatus = 'Sent';
      try {
        await sendShirtConfirmationEmail({
          email,
          name,
          shirtName,
          shirtColor,
          shirtSize,
          amount,
        });
      } catch (error: any) {
        console.error('[Webhook] Failed to send shirt confirmation email:', error);
        emailStatus = 'Failed';
      }

      // Step 5a: Create communication record for shirt order.
      try {
        await createCommunicationRecord({
          email,
          subject: 'Your shirt is being made right now.',
          body: `Shirt order (stockpile, number not yet assigned): ${shirtName} (${shirtColor}, ${shirtSize}) / $${amount.toFixed(2)}`,
          status: emailStatus,
          stripePaymentIntentId: paymentIntentId,
        });
      } catch (error) {
        console.error('[Webhook] Failed to create communication record:', error);
      }

      console.log('[Webhook] Successfully processed shirt order:', {
        sessionId: session.id,
        donorId,
        donationId,
        shirt: `${shirtName} / ${shirtColor} / ${shirtSize}`,
        assigned: 'pending stockpile reconciliation',
      });

      // Ping Kevin (email + SMS gateway) — non-fatal.
      console.log('[WH] S7: admin notify (shirt)');
      try {
        await sendAdminOrderNotification({
          kind: 'Shirt',
          customerName: name,
          customerEmail: email,
          amount,
          isRecurring: false,
          shirtName,
          shirtColor,
          shirtSize,
          stripeSessionId: session.id,
        });
      } catch (err: any) {
        console.error('[WH] admin notify failed:', String(err?.message || err).slice(0, 200));
      }

      // Step 8: Enroll shirt-only buyer into the nurture drip sequence.
      // The cron at /api/cron/drip picks them up and sends generic follow-up
      // emails over ~30 days nudging toward visiting their number and
      // sponsoring. Under the stockpile model, DripChildName / DripShirtNumber
      // stay blank — the drip templates already handle that case with
      // generic copy ("the child connected to your shirt") and fall back to
      // beanumber.org instead of a child-specific URL.
      //
      // Branch on session.metadata.sold_in_person to route market-booth
      // buyers (who have the shirt in hand) onto a different pipeline name
      // — 'shirt_nurture_inperson' — and a shorter first-email delay of 3
      // days instead of 10. The day-0 copy on the in-person variant says
      // "your shirt is in your hands" instead of "your shirt's in the mail."
      const isMarketSale = session.metadata?.sold_in_person === 'true';
      const dripPipelineName = isMarketSale ? 'shirt_nurture_inperson' : 'shirt_nurture';
      const dripDelayDays = isMarketSale ? 3 : 10;
      const dripNextSendDate = new Date(Date.now() + dripDelayDays * 86400000);
      const dripNextSendStr = dripNextSendDate.toISOString().split('T')[0];


      // Enroll in Postgres so the drip cron can find this donor. Email is
      // the join key: mirrorDripFields updates by lower(email) match.
      await mirrorToPostgres('drip-fields', async () => {
        await mirrorDripFields({
          email,
          dripPipeline: dripPipelineName,
          dripStage: 0,
          dripNextSend: dripNextSendDate,
        });
      });
      console.log(`[WH] Enrolled in ${dripPipelineName} drip (no number yet), next send ${dripNextSendStr}`);

      return { donorId, donationId };

    } else if (isPortalRepeat) {
      // --- SHOP YOUR NUMBER FLOW (memo §5) ---
      //
      // An active sponsor is reordering a shirt that ships stamped with
      // their EXISTING shirt number, not a newly-assigned one. The
      // sponsor-to-child relationship is already established; this is
      // just an additional physical product purchase.
      //
      // We skip: child assignment, new sponsorship creation, drip
      // enrollment, the lockbox/reveal flow.
      //
      // We do: update donor lifetime giving, create a Donation record
      // tagged 'Portal Repeat', create a Fulfillment row stamped with
      // the existing shirt number, hand it to Printful (the tees print
      // there since TEES_VIA_PRINTFUL), send a brief reorder
      // confirmation, ping admin.
      const shirtName = session.metadata?.shirt_name || 'Unknown';
      const shirtColor = session.metadata?.shirt_color || 'Unknown';
      const shirtSize = session.metadata?.shirt_size || 'Unknown';
      const existingShirtNumber = parseInt(session.metadata?.existing_shirt_number || '0', 10);
      const childDisplayName = session.metadata?.child_display_name || '';
      const sponsorCode = session.metadata?.sponsor_code || '';
      // Who makes it follows the catalog, the same as a cart tee. A
      // colorway that is no longer in the catalog stays in Kevin's queue.
      const reorderProductId = session.metadata?.shirt_id || '';
      const reorderViaPrintful = getProduct(reorderProductId)?.fulfillment === 'printful';
      // For Kevin's order email: who makes it, and whether Printful has it.
      const reorderPieceLabel = [pieceName(reorderProductId || null), shirtColor, shirtSize].filter(Boolean).join(', ');
      let reorderMakerLine = adminMakerLine({
        piece: reorderPieceLabel,
        maker: reorderViaPrintful ? 'printful' : 'inhouse',
        sent: null,
      });

      console.log(
        `[WH] S2: portal-repeat flow, shirt=${shirtName}, #${existingShirtNumber}, sponsor=${sponsorCode}, ${reorderViaPrintful ? 'printful' : 'inhouse'}`
      );

      const donorId = await donorPromise;
      console.log('[WH] S3: donor resolved, id=' + donorId);

      // Fulfillment row BEFORE the donation upsert, same ordering reason
      // as the standard shirt flow (idempotency guard might short-circuit
      // a retry otherwise).
      if (existingShirtNumber > 0) {
        try {
          const rowId = await createFulfillmentRecord({
            shirtNumber: existingShirtNumber,
            design: 'Number Tee',  // 2026 lineup: every shirt is the same design (4 colorways)
            shirtColor,
            shirtSize,
            buyerName: name,
            buyerEmail: email,
            address: address || null,
            // The extra shirt is often for someone else in the house.
            shipName: shipping.name,
            childName: childDisplayName,
            orderDate: donationDate,
            stripeSessionId: session.id,
            itemIndex: 0,
            // REORDER_NOTE is what keeps this row on its number and out
            // of the reveal: see orders-copy.ts.
            notes: reorderViaPrintful
              ? `Printful dropship ${REORDER_NOTE}: sponsor ${sponsorCode} ordered another shirt with their own #${existingShirtNumber}. Same number, same kid.`
              : `Portal reorder — sponsor ${sponsorCode} reordering with their existing #${existingShirtNumber}. Press that number on the back of the shirt below the main design (do NOT assign a new number).`,
            productId: reorderProductId || undefined,
            fulfillmentSource: reorderViaPrintful ? 'printful' : 'inhouse',
          });
          if (reorderViaPrintful && rowId) {
            // Non-fatal, like a cart piece: a failure leaves the row in
            // the admin Printful tab with a Retry and emails Kevin.
            const sub = await submitPrintfulOrder(rowId);
            console.log('[WH] Printful submit for reorder:', sub.ok ? `order ${sub.printfulOrderId} #${sub.shirtNumber}` : `FAILED ${sub.error}`);
            reorderMakerLine = adminMakerLine({
              piece: reorderPieceLabel,
              maker: 'printful',
              sent: { ok: sub.ok, status: sub.status, number: sub.shirtNumber != null ? formatShirtNumber(sub.shirtNumber) : null, error: sub.error },
            });
          }
        } catch (err: any) {
          console.error('[WH] Fulfillment record failed (portal-repeat):', String(err?.message || err).slice(0, 200));
        }
      }

      console.log('[WH] S4: upsert donation (portal-repeat)');
      const donationId = await upsertDonation(paymentIntentId, {
        sessionId: session.id,
        customerId: stripeCustomerId,
        donorId,
        amount,
        currency,
        donationDate,
        isRecurring: false,
        subscriptionId: null,
        status,
        email,
        name,
        organization: organization || undefined,
        address,
        donationSource: 'Portal Repeat',
        notes: `Portal reorder: ${shirtName} / ${shirtColor} / ${shirtSize} / Re-using #${existingShirtNumber} (${childDisplayName})${session.metadata?.ref_code ? ` [Ref: ${session.metadata.ref_code}]` : ''}${session.metadata?.promo_code ? ` [Promo: ${session.metadata.promo_code} ${session.metadata.promo_percent_off || ''}%]` : ''}`,
      });

      let emailStatus = 'Sent';
      try {
        await sendShirtConfirmationEmail({
          email,
          name,
          shirtName,
          shirtColor,
          shirtSize,
          amount,
          isPortalRepeat: true,
          shirtNumber: existingShirtNumber,
          childDisplayName,
          printful: reorderViaPrintful,
        });
      } catch (error: any) {
        console.error('[Webhook] Failed to send portal-repeat confirmation email:', error);
        emailStatus = 'Failed';
      }

      try {
        await createCommunicationRecord({
          email,
          subject: `Your reorder is being made (#${existingShirtNumber}).`,
          body: `Portal reorder: ${shirtName} (${shirtColor}, ${shirtSize}) / $${amount.toFixed(2)} / Re-using #${existingShirtNumber} (${childDisplayName})`,
          status: emailStatus,
          stripePaymentIntentId: paymentIntentId,
        });
      } catch (error) {
        console.error('[Webhook] Failed to create communication record (portal-repeat):', error);
      }

      console.log('[Webhook] Successfully processed portal-repeat order:', {
        sessionId: session.id,
        donorId,
        donationId,
        shirt: `${shirtName} / ${shirtColor} / ${shirtSize}`,
        existingNumber: existingShirtNumber,
        sponsorCode,
      });

      try {
        await sendAdminOrderNotification({
          kind: 'Shirt',
          customerName: name,
          customerEmail: email,
          amount,
          isRecurring: false,
          shirtName,
          shirtColor,
          shirtSize,
          childDisplayName,
          shirtNumber: existingShirtNumber,
          stripeSessionId: session.id,
          makerLines: [reorderMakerLine],
        });
      } catch (err: any) {
        console.error('[WH] admin notify failed (portal-repeat):', String(err?.message || err).slice(0, 200));
      }

      // Deliberately skip drip enrollment — they're already a sponsor.

      return { donorId, donationId, isPortalRepeat: true, existingShirtNumber };

    } else if (isMerchPurchase) {
      // --- NUMBER COLLECTION MERCH FLOW ---
      //
      // Active sponsor bought a hoodie / hat / sticker pack from the
      // /[number] page. The merch carries their child's shirt number.
      //
      // We deliberately skip Fulfillment row creation here — merch
      // volume is small and Kevin makes each piece by hand. The
      // admin notification email has everything needed to fulfill:
      // item, sponsor's number, size, ship-to address. We DO record
      // the Donation so retention/LTV reporting picks it up.
      const merchType = session.metadata?.merch_type || 'unknown';
      const merchName = session.metadata?.merch_name || 'Merch item';
      const shirtNumber = session.metadata?.shirt_number || '?';
      const size = session.metadata?.size || '';
      const sponsorCode = session.metadata?.sponsor_code || '';
      const childDisplayName = session.metadata?.child_display_name || '';

      console.log(
        `[WH] S2: merch flow, ${merchName}, #${shirtNumber}${size ? `, size ${size}` : ''}`
      );

      const donorId = await donorPromise;

      // Step 3: Donation record for accounting + LTV reporting. The
      // Donation Source 'Merch' is stored as written (donation_source is
      // free text in Postgres).
      const donationId = await upsertDonation(paymentIntentId, {
        sessionId: session.id,
        customerId: stripeCustomerId,
        donorId,
        amount,
        currency,
        donationDate,
        isRecurring: false,
        subscriptionId: null,
        status,
        email,
        name,
        organization: organization || undefined,
        address,
        donationSource: 'Merch',
        notes: `Number Collection — ${merchName}${size ? ` (Size ${size})` : ''} stamped with #${shirtNumber}, connected to ${childDisplayName || 'sponsor kid'}. Sponsor ${sponsorCode}.`,
      });

      // Step 4: Confirmation email to the buyer.
      let emailStatus = 'Sent';
      try {
        await sendMerchConfirmationEmail({
          email,
          name,
          merchName,
          shirtNumber: String(shirtNumber),
          size,
          amount,
          childDisplayName,
        });
      } catch (err) {
        console.error('[WH] Failed to send merch confirmation email:', err);
        emailStatus = 'Failed';
      }

      // Step 5: Communication record (audit trail)
      try {
        await createCommunicationRecord({
          email,
          subject: `Your ${merchName} order is being made.`,
          body: `Merch order: ${merchName}${size ? ` (${size})` : ''}, #${shirtNumber}, ${childDisplayName || ''} / $${amount.toFixed(2)}`,
          status: emailStatus,
          stripePaymentIntentId: paymentIntentId,
        });
      } catch (err) {
        console.error('[WH] Failed to create communication record (merch):', err);
      }

      // Step 6: Admin email — what Kevin needs to fulfill the order.
      console.log('[WH] S6: admin notify (merch)');
      try {
        const fromEmail = getEmailConfig().fromEmail;
        const adminEmail = process.env.ADMIN_NOTIFY_EMAIL || 'kevin@beanumber.org';
        const shipAddr = address
          ? `${address.line1 || ''}${address.line2 ? `, ${address.line2}` : ''}, ${address.city || ''}, ${address.state || ''} ${address.postal_code || ''}`.replace(/^,\s*/, '')
          : '(no shipping address on file)';
        const adminHtml = `
          <p><strong>${name || 'unknown buyer'}</strong> just ordered a <strong>${merchName}</strong>${size ? ` (size ${size})` : ''} with <strong>#${shirtNumber}</strong> on it.</p>
          <p><strong>What to make:</strong> ${merchName}${size ? ` size ${size}` : ''}, press/embroider #${shirtNumber}.</p>
          <p><strong>Ship to:</strong><br>${name}<br>${shipAddr}</p>
          <p><strong>Sponsor:</strong> ${sponsorCode} (${childDisplayName || 'child'})<br><strong>Buyer email:</strong> ${email}</p>
          <p><strong>Paid:</strong> $${amount.toFixed(2)} (Stripe session ${session.id})</p>
        `;
        await sendEmail({
          to: { email: adminEmail, name: 'Kevin' },
          from: { email: fromEmail, name: 'BAN Orders' },
          subject: `Merch order: ${merchName} #${shirtNumber}${size ? ` (${size})` : ''}`,
          html: adminHtml,
        });
      } catch (err: any) {
        console.error('[WH] merch admin notify failed:', String(err?.message || err).slice(0, 200));
      }

      // No drip enrollment, no Sponsorship changes. The sponsor is
      // already in the relationship; this purchase deepens it but
      // doesn't change the relationship structure.

      return { donorId, donationId, isMerchPurchase: true, merchType, shirtNumber };

    } else if (isChristmasGift) {
      // --- CHRISTMAS GIFT FLOW ---
      const campaignYear = session.metadata?.campaign_year || String(new Date().getUTCFullYear());
      const shirtNumber = session.metadata?.shirt_number || '';
      const childFirstName = session.metadata?.child_first_name || '';
      const kidsCovered = session.metadata?.kids_covered || '';

      console.log(`[WH] S2: christmas flow, $${amount}${shirtNumber ? ` from #${shirtNumber}` : ''}`);

      const donorId = await donorPromise;

      const donationId = await upsertDonation(paymentIntentId, {
        sessionId: session.id,
        customerId: stripeCustomerId,
        donorId,
        amount,
        currency,
        donationDate,
        isRecurring: false,
        subscriptionId: null,
        status,
        email,
        name,
        organization: organization || undefined,
        address,
        donationSource: `Christmas ${campaignYear}`,
        notes: `Christmas ${campaignYear} clothes and shoes${kidsCovered ? `, ${kidsCovered} kid${kidsCovered === '1' ? '' : 's'}` : ''}${shirtNumber ? `, given from #${shirtNumber}${childFirstName ? ` (${childFirstName})` : ''}'s page` : ''}. Restricted: clothes and shoes for the kids at Hope Bridge; overflow to where the campus needs it most.`,
      });

      // Word the receipt by where the fund stood before this gift. The
      // donation above is already counted, so subtract it back out.
      let pastGoal = false;
      try {
        pastGoal = (await christmasRaised({ fresh: true })) - amount >= CHRISTMAS.goal;
      } catch {
        // Present wording is the safe default.
      }

      let emailStatus = 'Sent';
      try {
        await sendChristmasGiftEmail({
          paidAt,
          email,
          name,
          amount,
          campaignYear,
          shirtNumber,
          childFirstName,
          kidsCovered,
          pastGoal,
        });
      } catch (err) {
        console.error('[WH] Failed to send christmas gift email:', err);
        emailStatus = 'Failed';
      }

      try {
        await createCommunicationRecord({
          email,
          subject: `Thank you for the Christmas present.`,
          body: `Christmas ${campaignYear} gift of $${amount.toFixed(2)}${shirtNumber ? ` from #${shirtNumber}'s page` : ''}.`,
          status: emailStatus,
          stripePaymentIntentId: paymentIntentId,
        });
      } catch (err) {
        console.error('[WH] Failed to create communication record (christmas):', err);
      }

      console.log('[WH] S5: admin notify (christmas)');
      try {
        const fromEmail = getEmailConfig().fromEmail;
        const adminEmail = process.env.ADMIN_NOTIFY_EMAIL || 'kevin@beanumber.org';
        await sendEmail({
          to: { email: adminEmail, name: 'Kevin' },
          from: { email: fromEmail, name: 'BAN Orders' },
          subject: `Christmas gift: $${amount.toFixed(2)}${shirtNumber ? ` from #${shirtNumber}` : ''}`,
          html: `
            <p><strong>${name || 'unknown giver'}</strong> gave <strong>$${amount.toFixed(2)}</strong> to the Christmas ${campaignYear} clothes and shoes fund${kidsCovered ? ` (${kidsCovered} kid${kidsCovered === "1" ? "" : "s"})` : ""}.</p>
            <p>${shirtNumber ? `Given from #${shirtNumber}${childFirstName ? ` (${childFirstName})` : ''}'s page.` : 'Given from the donate page.'}</p>
            <p><strong>Email:</strong> ${email}<br><strong>Stripe session:</strong> ${session.id}</p>
          `,
        });
      } catch (err: any) {
        console.error('[WH] christmas admin notify failed:', String(err?.message || err).slice(0, 200));
      }

      return { donorId, donationId, isChristmasGift: true, shirtNumber };

    } else if (isGiftSponsorship) {
      // --- GIFT SPONSORSHIP FLOW (memo §11) ---
      //
      // A gifter (the Stripe customer on this session) paid $25 to gift
      // a sponsorship to someone else. The recipient's identity comes in
      // via metadata. We:
      //  - Create the gifter as a Donor and book the $25 donation under them.
      //  - Assign the next available child to the RECIPIENT's email/name
      //    (the Child record's ShirtBuyer fields reflect the recipient
      //    because they're the future relationship owner — the gifter's
      //    identity stays on the Donation, not the Child).
      //  - Email the recipient a gift card with the assigned shirt number
      //    and a link to /children/[number]?gift=true&from=[gifter] so the
      //    reveal moment is preserved.
      //  - Email the gifter a confirmation/receipt.
      //  - No drip enrollment, no new sponsorship subscription. The
      //    recipient converts (if they choose) by clicking through to
      //    /[number] and using the SponsorButton from there.
      const recipientName = (session.metadata?.recipient_name || '').trim();
      const recipientEmail = (session.metadata?.recipient_email || '').trim().toLowerCase();
      const gifterName = (session.metadata?.gifter_name || '').trim() || (isPlaceholderName(name) ? '' : name);
      const giftMessage = session.metadata?.gift_message || '';

      console.log(
        `[WH] S2: gift-sponsorship flow, gifter=${email}, recipient=${recipientEmail}`
      );

      if (!recipientEmail || !recipientName) {
        // Required fields missing — treat as a regular $25 donation so we
        // don't lose the money, but flag for manual fix.
        console.error('[WH] gift_sponsorship missing recipient info, falling back to donation', {
          sessionId: session.id,
        });
      }

      // Parallelize: gifter donor lookup + recipient's child assignment.
      let assignedChild: Awaited<ReturnType<typeof assignNextShirtChild>> = null;
      let donorId: string;
      try {
        const [donorResult, childResult] = await Promise.all([
          donorPromise,
          recipientEmail && recipientName
            ? assignNextShirtChild(recipientEmail, recipientName).catch(err => {
                console.error('[Webhook] Gift child assignment error:', err);
                return null;
              })
            : Promise.resolve(null),
        ]);
        donorId = donorResult;
        assignedChild = childResult;
      } catch (error) {
        throw error;
      }

      // Book the gifter's $25 donation under source 'Gift Sponsorship'.
      const assignmentNote = assignedChild
        ? ` / Assigned to #${assignedChild.shirtNumber} (${assignedChild.displayName})`
        : ' / No child assigned (out of stock or assignment failed)';
      const donationId = await upsertDonation(paymentIntentId, {
        sessionId: session.id,
        customerId: stripeCustomerId,
        donorId,
        amount,
        currency,
        donationDate,
        isRecurring: false,
        subscriptionId: null,
        status,
        email,
        name: gifterName,
        organization: organization || undefined,
        address,
        donationSource: 'Gift Sponsorship',
        notes:
          `Gift to ${recipientName || 'unknown'} <${recipientEmail || 'unknown'}>` +
          assignmentNote +
          (giftMessage ? ` / Message: ${giftMessage.slice(0, 200)}` : ''),
        childLegacyId: assignedChild?.childId,
      });

      // Email the recipient — the reveal hook.
      let recipientEmailStatus = 'Sent';
      if (recipientEmail && recipientName && assignedChild) {
        try {
          await sendGiftCardEmail({
            recipientEmail,
            recipientName,
            gifterName,
            giftMessage,
            shirtNumber: assignedChild.shirtNumber,
            childDisplayName: assignedChild.displayName,
          });
        } catch (err: any) {
          console.error('[Webhook] Gift card email failed:', String(err?.message || err).slice(0, 200));
          recipientEmailStatus = 'Failed';
        }
      } else {
        recipientEmailStatus = 'Skipped';
      }

      // Email the gifter — receipt + thanks.
      let gifterEmailStatus = 'Sent';
      try {
        await sendGifterConfirmationEmail({
          paidAt,
          gifterEmail: email,
          gifterName,
          recipientName,
          recipientEmail,
          amount,
        });
      } catch (err: any) {
        console.error('[Webhook] Gifter confirmation failed:', String(err?.message || err).slice(0, 200));
        gifterEmailStatus = 'Failed';
      }

      // Communication record covers both emails as one transaction.
      try {
        await createCommunicationRecord({
          email,
          subject: `Gift sponsorship → ${recipientEmail || 'unknown'} (#${assignedChild?.shirtNumber || '?'})`,
          body:
            `Gift sponsorship: gifter=${email} -> recipient=${recipientName} <${recipientEmail}> ` +
            `/ $${amount.toFixed(2)} ` +
            `/ Assigned #${assignedChild?.shirtNumber || 'none'} ${assignedChild?.displayName || ''} ` +
            `/ Recipient email: ${recipientEmailStatus} / Gifter email: ${gifterEmailStatus}`,
          status: recipientEmailStatus === 'Sent' ? 'Sent' : 'Failed',
          stripePaymentIntentId: paymentIntentId,
        });
      } catch (error) {
        console.error('[Webhook] Failed to create communication record (gift_sponsorship):', error);
      }

      console.log('[Webhook] Successfully processed gift sponsorship:', {
        sessionId: session.id,
        donorId,
        donationId,
        gifter: email,
        recipient: recipientEmail,
        assignedShirtNumber: assignedChild?.shirtNumber || null,
      });

      // Admin ping — Kevin sees a gift go out same as any other order.
      try {
        await sendAdminOrderNotification({
          kind: 'Sponsorship',
          customerName: (gifterName || 'Anonymous') + ' (gift to ' + recipientName + ')',
          customerEmail: email,
          amount,
          isRecurring: false,
          childDisplayName: assignedChild?.displayName,
          shirtNumber: assignedChild?.shirtNumber,
          stripeSessionId: session.id,
        });
      } catch (err: any) {
        console.error('[WH] admin notify failed (gift):', String(err?.message || err).slice(0, 200));
      }

      return { donorId, donationId, isGiftSponsorship: true, assignedChild };

    } else {
      // --- STANDARD DONATION FLOW ---
      console.log('[WH] S2: donation flow');
      const donorId = await donorPromise;
      console.log('[WH] S3: donor resolved, id=' + donorId);

      // Step 2b: Create donation record (idempotent)
      console.log('[WH] S4: upsert donation (standard)');
      const donationId = await upsertDonation(paymentIntentId, {
        sessionId: session.id,
        customerId: stripeCustomerId,
        donorId,
        amount,
        currency,
        donationDate,
        isRecurring,
        subscriptionId,
        status,
        email,
        name,
        organization: organization || undefined,
        address,
      });

      // Step 3b: Send thank-you email
      let emailStatus = 'Sent';
      try {
        await sendThankYouEmail({
          email,
          name,
          amount,
          currency,
          isRecurring,
          donationDate,
        });
      } catch (error: any) {
        console.error('[Webhook] Failed to send email:', error);
        emailStatus = 'Failed';
      }

      // Step 4b: Create communication record
      try {
        await createCommunicationRecord({
          email,
          subject: isRecurring ? 'You are giving monthly now. Thank you.' : 'Thank you. This matters.',
          body: `${isRecurring ? 'Monthly gift' : 'One-time gift'} of $${amount.toFixed(2)}.`,
          status: emailStatus,
          stripePaymentIntentId: paymentIntentId,
        });
      } catch (error) {
        console.error('[Webhook] Failed to create communication record:', error);
      }

      console.log('[Webhook] Successfully processed donation:', {
        sessionId: session.id,
        donorId,
        donationId,
      });

      // Ping Kevin (email + SMS gateway) — non-fatal.
      console.log('[WH] S5: admin notify (donation)');
      try {
        await sendAdminOrderNotification({
          kind: 'Donation',
          customerName: name,
          customerEmail: email,
          amount,
          isRecurring,
          stripeSessionId: session.id,
        });
      } catch (err: any) {
        console.error('[WH] admin notify failed:', String(err?.message || err).slice(0, 200));
      }

      // Step 9: Enroll one-time donors into donor_convert drip.
      // Monthly donors (isRecurring) skip this — they're already committed.
      if (!isRecurring && email) {
        try {
          const dripStartDate = new Date();
          dripStartDate.setUTCDate(dripStartDate.getUTCDate() + 5);
          const dripNextSend = dripStartDate.toISOString().split('T')[0];

          await mirrorToPostgres('donor-convert-drip-fields', async () => {
            await mirrorDripFields({
              email,
              dripPipeline: 'donor_convert',
              dripStage: 0,
              dripNextSend: dripStartDate,
            });
          });
          console.log('[WH] Enrolled in donor_convert drip, next send:', dripNextSend);
        } catch (err: any) {
          console.error('[WH] donor_convert drip enrollment failed:', String(err?.message || err).slice(0, 200));
        }
      }

      return { donorId, donationId };
    }
  } catch (error: any) {
    console.error('[WH] CRASH msg:', String(error?.message || error).slice(0, 300));
    console.error('[WH] CRASH stack:', String(error?.stack || '').slice(0, 500));
    throw error;
  } finally {
    // The handler has SEVEN distinct return branches inside the try
    // (cart, shirt, shirt+monthly, sponsorship, portal_repeat, merch,
    // gift, donation) and a throw path. Awaiting the shipping refund
    // in a finally block covers all of them — no matter which branch
    // fires or whether the main flow throws, the refund promise
    // settles before this function returns control to Vercel, so
    // serverless can't cut the refund off mid-flight.
    //
    // .catch on the await is defense-in-depth — the helper already
    // swallows its own errors, but if a bug ever escapes, the finally
    // shouldn't mask the primary error/return with a rejection.
    await shippingRefundPromise.catch(() => {});
  }
}

// Verify webhook signature
async function verifyWebhookSignature(
  request: NextRequest,
  stripe: Stripe
): Promise<Stripe.Event | null> {
  const body = await request.text();
  const signature = request.headers.get('stripe-signature');

  if (!signature) {
    console.error('[Webhook] No signature found');
    return null;
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error('[Webhook] STRIPE_WEBHOOK_SECRET is not set');
    return null;
  }

  try {
    const event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
    return event;
  } catch (err: any) {
    console.error('[Webhook] Signature verification failed:', err.message);
    return null;
  }
}

/**
 * Handle customer.subscription.deleted.
 *
 * A sponsor canceled (or their subscription ended). We find the Sponsorship
 * record by StripeSubscriptionID and mark it Ended + AuthStatus=Inactive so
 * they can't log in to the portal anymore and they drop out of active-sponsor
 * counts.
 *
 * ChildRevealedAt is left alone — they already met their child, and historical
 * reveal state should be preserved for auditability even after cancellation.
 */
async function handleSubscriptionCanceled(subscription: Stripe.Subscription): Promise<void> {
  const subscriptionId = subscription.id;

  // Flip every sponsorship on this subscription to Cancelled.
  await mirrorToPostgres(
    `sub.deleted ${subscriptionId}`,
    () => mirrorSubscriptionDeleted(subscriptionId)
  );

}

/**
 * Handle charge.refunded.
 *
 * Stripe fires this on full and partial refunds. We find the Donation row by
 * the charge's payment_intent and flip Payment Status to Refunded. For partial
 * refunds we leave the original Donation Amount in place and append a note
 * with the refunded amount — keeps the paper trail intact.
 */
async function handleChargeRefunded(charge: Stripe.Charge): Promise<void> {
  const paymentIntentId =
    typeof charge.payment_intent === 'string'
      ? charge.payment_intent
      : charge.payment_intent?.id;

  if (!paymentIntentId) {
    console.error('[Webhook] charge.refunded event has no payment_intent:', charge.id);
    return;
  }

  const amountRefundedCents = charge.amount_refunded ?? 0;
  const amountTotalCents = charge.amount ?? 0;
  const isFullRefund = amountRefundedCents >= amountTotalCents;
  const refundedDollars = (amountRefundedCents / 100).toFixed(2);

  // Record the refund on the donations row.
  await mirrorToPostgres(
    `refund ${paymentIntentId}`,
    () =>
      mirrorRefund({
        stripePaymentIntentId: paymentIntentId,
        partial: !isFullRefund,
        refundedAmount: amountRefundedCents / 100,
        refundedAt: new Date(),
      })
  );
  console.log(
    '[Webhook] Refund recorded for payment_intent',
    paymentIntentId,
    isFullRefund ? '(full)' : `(partial $${refundedDollars})`
  );

}

export async function POST(request: NextRequest) {
  try {
    // Validate environment variables (non-blocking for webhook)
    validateWebhookEnvVars();
    
    const stripe = await getStripe();
    const event = await verifyWebhookSignature(request, stripe);

    if (!event) {
      return NextResponse.json(
        { error: 'Webhook signature verification failed' },
        { status: 400 }
      );
    }

    console.log('[Webhook] Received event:', event.type);

    // Handle different event types
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        await handleCheckoutSessionCompleted(session, new Date(event.created * 1000));
        break;
      }

      // A checkout page closed without a payment: free its held
      // numbers and, if the buyer opted in, send one cart reminder.
      case 'checkout.session.expired': {
        const session = event.data.object as Stripe.Checkout.Session;
        await handleCheckoutSessionExpired(session);
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;
        console.log('[Webhook] Subscription event:', event.type, subscription.id);


        // Mirror the subscription row and, on .created, move the donor
        // to the right drip pipeline.
        {
          const custIdMirror =
            typeof subscription.customer === 'string'
              ? subscription.customer
              : subscription.customer?.id || '';
          const subAnyM = subscription as any;
          const amountM = subAnyM.items?.data?.[0]?.price?.unit_amount
            ? subAnyM.items.data[0].price.unit_amount / 100
            : 25;
          // Newer Stripe versions keep the period end on the item.
          const periodEndM = subscriptionPeriodEnd(subAnyM);
          const startDateM = subAnyM.start_date
            ? new Date(subAnyM.start_date * 1000)
            : new Date();

          // Resolve donor email — Stripe customer.email is the
          // canonical source; if the bridge can&rsquo;t find a donor by
          // customer id it&rsquo;ll fall back to email or stub-create.
          let donorEmailMirror = '';
          try {
            const stripeM = await getStripe();
            const customer = custIdMirror
              ? await stripeM.customers.retrieve(custIdMirror)
              : null;
            if (customer && !('deleted' in customer && customer.deleted)) {
              donorEmailMirror =
                (customer as Stripe.Customer).email || '';
            }
          } catch (e) {
            console.warn('[WH] customer lookup for pg mirror failed:', e);
          }

          await mirrorToPostgres(
            `subscription ${subscription.id}`,
            () =>
              mirrorSubscription({
                stripeSubscriptionId: subscription.id,
                stripeCustomerId: custIdMirror,
                donorEmail: donorEmailMirror,
                status: subscription.status,
                amount: amountM,
                frequency: 'monthly',
                startDate: startDateM,
                currentPeriodEnd: periodEndM,
              })
          );

          // On .created the buyer has converted. Sponsorship subs
          // (order_type='sponsorship') go to sponsor_onboard; monthly
          // donations go to monthly_donor.
          //
          // Drip-drift fix (June 2026): a sponsorship sub ALWAYS moves the
          // donor to sponsor_onboard, even off shirt_sponsor / shirt_nurture
          // (those are conversion drips and the conversion just happened;
          // Christina kept getting 'have you sponsored yet?' after she had).
          // The one preserve case: a NON-sponsorship sub landing on a donor
          // still in a shirt drip leaves that drip alone, because their
          // shirt journey is still the relevant one.
          //
          // A monthly added after checkout (order_type 'stay_upgrade') is
          // not touched here: handleStayUpgradeCompleted puts that buyer on
          // the cart monthly series, whichever of the two events lands first.
          if (
            event.type === 'customer.subscription.created' &&
            donorEmailMirror &&
            subscription.metadata?.order_type !== STAY_UPGRADE_ORDER_TYPE
          ) {
            const subMetaM = subscription.metadata || {};
            const isSponsorshipM = subMetaM.order_type === 'sponsorship';
            const targetPipelineM = isSponsorshipM ? 'sponsor_onboard' : 'monthly_donor';
            try {
              const donorRow = await getDonorByEmail(donorEmailMirror);
              const currentPipeline = donorRow?.dripPipeline || '';
              const isInShirtDrip =
                currentPipeline === 'shirt_sponsor' || currentPipeline === 'shirt_nurture';
              if (isInShirtDrip && !isSponsorshipM) {
                console.log(`[WH] Donor in ${currentPipeline} + non-sponsorship sub created, leaving drip alone`);
              } else {
                const dripStartM = new Date();
                dripStartM.setUTCDate(dripStartM.getUTCDate() + 3);
                await mirrorToPostgres(
                  `drip ${donorEmailMirror}`,
                  () =>
                    mirrorDripFields({
                      email: donorEmailMirror,
                      dripPipeline: targetPipelineM,
                      dripStage: 0,
                      dripNextSend: dripStartM,
                      // Keep the kid name / number the donor already carries.
                      dripChildName: donorRow?.dripChildName ?? null,
                      dripShirtNumber: donorRow?.dripShirtNumber ?? null,
                    })
                );
                console.log(
                  isInShirtDrip
                    ? `[WH] Migrated ${currentPipeline} → ${targetPipelineM}: ${donorEmailMirror}`
                    : `[WH] Enrolled in ${targetPipelineM} drip: ${donorEmailMirror}`
                );
              }
            } catch (err: any) {
              console.error('[WH] drip enrollment on subscription.created failed (non-fatal):', String(err?.message || err).slice(0, 200));
            }
          }
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        console.log('[Webhook] Subscription canceled:', subscription.id);
        await handleSubscriptionCanceled(subscription);
        break;
      }

      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        console.log('[Webhook] Charge refunded:', charge.id, 'payment_intent:', charge.payment_intent);
        await handleChargeRefunded(charge);
        break;
      }

      case 'invoice.payment_succeeded': {
        // Cast to any to access all invoice properties (Stripe types can be restrictive)
        const invoice = event.data.object as Record<string, any>;
        console.log('[Webhook] Invoice payment succeeded:', invoice.id);

        // Import the recurring payment tool dynamically to avoid circular deps
        const { processRecurringPaymentTool } = await import('@/lib/tools');

        // Process recurring subscription payments
        // Newer Stripe versions leave the payment intent off the
        // invoice. Ask for it, so the renewal is keyed the way a refund
        // of it (charge.refunded) looks it up. Without it the renewal is
        // still written down, keyed on the invoice id.
        let paidWith: string | undefined;
        if (renewalNeedsPaymentIntent(invoice)) {
          try {
            const stripePay = await getStripe();
            const payments = await stripePay.invoicePayments.list({ invoice: invoice.id, limit: 10 });
            paidWith = invoicePaymentIntentId({ payments });
          } catch (e) {
            console.warn('[Webhook] Could not read the invoice payment (keying on invoice id):', e instanceof Error ? e.message : e);
          }
        }

        // Reads the subscription from wherever this Stripe version puts
        // it. The old invoice.subscription was empty on every event we
        // got, so no renewal was ever written down (src/lib/stripe-invoice.ts).
        const result = await processRecurringPaymentTool(renewalInputFromInvoice(invoice, paidWith));
        // The renewal could not be written down: answer with an error so
        // Stripe sends the event again (it retries for days, and the
        // write is idempotent). Before, it was logged and lost.
        if (!result.success && result.retryable) {
          throw new Error(`renewal not recorded, Stripe will retry: ${result.error}`);
        }

        if (result.success) {
          if (result.data?.skipped) {
            console.log('[Webhook] Invoice skipped:', result.data.skipReason);
          } else {
            console.log('[Webhook] Recurring payment processed:', {
              invoiceId: invoice.id,
              donationId: result.data?.donationId,
              emailSent: result.data?.emailSent,
            });
          }
        } else {
          console.error('[Webhook] Failed to process recurring payment:', result.error);
        }
        break;
      }

      default:
        console.log('[Webhook] Unhandled event type:', event.type);
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error('[WH] POST-FAIL msg:', String(error?.message || error).slice(0, 300));
    console.error('[WH] POST-FAIL stack:', String(error?.stack || '').slice(0, 500));
    return NextResponse.json(
      { error: error.message || 'Webhook processing failed' },
      { status: 500 }
    );
  }
}
