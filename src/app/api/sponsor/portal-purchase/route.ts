/**
 * Sponsor portal &mdash; "Shop Your Number" repeat purchase (memo §5).
 *
 * Active sponsors can order additional shirts that carry their existing
 * shirt number, not a newly-assigned one. This endpoint creates a
 * payment-mode Stripe Checkout Session with the existing number in
 * metadata; the webhook branches on `order_type=portal_repeat` to skip
 * the new-child-assignment logic, write the order to Fulfillment with
 * the existing number stamped, and hand it to Printful to print (the
 * tees print there since TEES_VIA_PRINTFUL in src/lib/products.ts).
 *
 * Auth: sponsor session cookie (same as /api/sponsor/updates).
 * Gating: sponsorship must be Active (anything else 403s). This makes
 * Shop Your Number a quiet retention lever &mdash; lapsed sponsors keep
 * their relationship but lose the order surface, per memo §7.
 *
 * Data layer: all reads go through src/lib/db/queries.ts (Postgres via
 * Drizzle). The Donation row for this purchase is created by the Stripe
 * webhook on `checkout.session.completed`, NOT here &mdash; this endpoint
 * is purely a checkout-session factory.
 */
import { NextRequest, NextResponse } from 'next/server';
import { readSponsorSession } from '@/lib/sponsor-session';
import { z } from 'zod';
import {
  getChildByChildId,
  getChildByRecordId,
  getDonorByEmail,
  getSponsorshipBySponsorCode,
  numberHolding,
} from '@/lib/db/queries';
import { getProduct, isPurchasable } from '@/lib/products';
import { resolveShirtNumberForClaim } from '@/lib/claim-resolve';
import { reorderNumber } from '@/lib/reorder-number';

const purchaseSchema = z.object({
  sponsorCode: z.string().min(1).max(64),
  shirtId: z.enum(['onyx', 'meadow', 'blossom', 'sky']),
  // Adult run S–2XL plus the July 2026 youth run.
  size: z.enum(['S', 'M', 'L', 'XL', '2XL', 'Youth S', 'Youth M', 'Youth L', 'Youth XL']),
  color: z.enum(['Onyx', 'Meadow', 'Blossom', 'Sky']),
  /**
   * The number the card showed. The server decides the number from the
   * sponsorship row; this is only checked against it, so the shirt can
   * never print a number other than the one the buyer was shown.
   * Optional so a page left open across a deploy still works.
   */
  shirtNumber: z.number().int().positive().max(1000000).optional(),
  /**
   * Optional path (relative, must start with '/') to route the buyer
   * back to on success. Used by the kid-page reorder CTA so a holder
   * lands back on /children/[N] instead of /sponsor (which doesn't
   * make sense for an unconverted holder). Ignored if malformed or
   * off-origin.
   */
  returnTo: z.string().min(1).max(128).optional(),
});

/**
 * The posted row must be the signed-in person's. Either it is the row
 * their session was made with, or it carries their email. The second
 * half matters for anyone with more than one sponsorship row (18 people
 * on 2026-12-08): the kid page posts the row that matches their email,
 * which is often not the row in the cookie, and the old code-only check
 * turned every one of those reorders away with "Unauthorized".
 */
async function ownsRow(sponsorCode: string, rowEmail: string | null | undefined): Promise<boolean> {
  const session = await readSponsorSession();
  if (!session) return false;
  if (session.sponsorCode && session.sponsorCode === sponsorCode) return true;
  const mine = (session.email || '').trim().toLowerCase();
  return mine !== '' && mine === (rowEmail || '').trim().toLowerCase();
}

async function getStripe() {
  const StripeModule = (await import('stripe')).default;
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    console.error('[Portal Purchase] STRIPE_SECRET_KEY is not set');
    throw new Error('Payment system configuration error.');
  }
  return new StripeModule(secretKey, { apiVersion: '2025-12-15.clover' });
}

export async function POST(request: NextRequest) {
  try {
    const parsed = purchaseSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map(i => i.message).join('; ') },
        { status: 400 }
      );
    }
    const { sponsorCode, shirtId, size, color, returnTo, shirtNumber: shownNumber } = parsed.data;

    // Nobody without a session gets as far as a lookup.
    if (!(await readSponsorSession())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // The catalog decides what can be made. Meadow has no youth sizes
    // at the print shop, so that pick stops here with a plain reason
    // instead of failing after the card is charged.
    const shirt = getProduct(shirtId);
    if (!shirt || !isPurchasable(shirtId, color, size)) {
      return NextResponse.json(
        { error: `${color} does not come in ${size}. Pick another size or color.` },
        { status: 400 }
      );
    }

    // 1. Look up the sponsorship row to check Active status + grab the
    //    kid linkage and sponsor identity.
    const sponsorship = await getSponsorshipBySponsorCode(sponsorCode);
    // Same answer for "no such row" and "not your row", so a code
    // cannot be tested from outside.
    if (!sponsorship || !(await ownsRow(sponsorCode, sponsorship.sponsorEmail))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Active + Holder both qualify — an unconverted shirt-holder can
    // reorder another shirt with their Number too (Kevin's 2026-07-10
    // ask: "reorder another shirt w that same number on it"). The
    // reorder path is intentionally not a conversion trigger — the
    // buyer doesn't get pushed into monthly sponsorship on the way
    // through; they just get another shirt. Lapsed sponsors still
    // lose the surface (memo §5 + §7).
    if (sponsorship.status !== 'Active' && sponsorship.status !== 'Holder') {
      return NextResponse.json(
        { error: 'Reorder is available for active sponsors and shirt-holders.' },
        { status: 403 }
      );
    }

    const sponsorEmail = sponsorship.sponsorEmail || '';
    const sponsorName = sponsorship.sponsorName || '';
    const childDisplayName = sponsorship.childDisplayName || '';

    // 2. Resolve the kid via UUID FK first, legacy ChildID text as
    //    fallback (transition-window pattern).
    let child = sponsorship.childId
      ? await getChildByRecordId(sponsorship.childId)
      : null;
    if (!child && sponsorship.childIdLegacy) {
      child = await getChildByChildId(sponsorship.childIdLegacy);
    }
    // A number past the first run has no kid row of its own: the claim
    // wrote a per-number id on the sponsorship and no kid link. The kid
    // behind the number is found the way the kid page finds them.
    const claimed = sponsorship.claimedShirtNumber ?? null;
    if (!child && claimed) {
      const identity = await resolveShirtNumberForClaim(claimed);
      child = identity?.canonicalRow ?? null;
    }
    if (!child) {
      return NextResponse.json(
        { error: 'No child match found on this sponsorship.' },
        { status: 400 }
      );
    }
    // The number is one the buyer HOLDS, read across all of their rows,
    // never the kid's own number when a claim exists anywhere and never
    // a number someone else holds (see reorder-number.ts).
    const holding = await numberHolding(sponsorEmail, child.shirtNumber);
    const pick = reorderNumber({
      claimed,
      heldByBuyer: holding.held,
      childNumber: child.shirtNumber,
      childNumberClaimedByOther: holding.claimedByOther,
      shown: shownNumber,
    });
    if (!pick.ok) {
      return NextResponse.json(
        {
          error:
            pick.reason === 'mismatch'
              ? `Your number is #${pick.held}. Open that number's page to order another shirt with it.`
              : pick.reason === 'not-holder'
                ? 'Another shirt with this number is for the person who holds it. If that is you, write to us and we will sort it out.'
                : 'We could not find the number on your sponsorship. Write to us and we will sort it out.',
        },
        { status: 400 }
      );
    }
    const shirtNumber = pick.number;

    // 3. Best-effort: look up the donor's existing Stripe Customer ID
    //    so the new Checkout Session can use saved payment methods (the
    //    one-tap promise of memo §2). If the donor record doesn't have
    //    one (older shirt-only buyers before sprint 2's customer-object
    //    continuity fix), we fall back to customer_email and Stripe
    //    creates one.
    let stripeCustomerId: string | null = null;
    if (sponsorEmail) {
      try {
        const donor = await getDonorByEmail(sponsorEmail);
        stripeCustomerId = donor?.stripeCustomerId ?? null;
      } catch (err) {
        console.warn('[Portal Purchase] Donor lookup failed, continuing without customer_id', err);
      }
    }

    const origin = request.headers.get('origin') || 'https://www.beanumber.org';

    // 4. Build the Stripe Checkout Session. Payment mode (no new
    //    subscription &mdash; the existing sponsorship is doing that work).
    //    Free shipping for repeat orders.
    const stripe = await getStripe();

    const childIdLegacy = sponsorship.childIdLegacy || child.childId || '';
    const metadata: Record<string, string> = {
      order_type: 'portal_repeat',
      shirt_id: shirtId,
      shirt_name: shirt.name,
      shirt_color: color,
      shirt_size: size,
      sponsor_code: sponsorCode,
      sponsor_email: sponsorEmail,
      sponsor_name: sponsorName,
      existing_shirt_number: String(shirtNumber),
      child_id: childIdLegacy,
      child_record_id: child.id,
      child_display_name: childDisplayName,
      customer_name: sponsorName,
    };

    const sessionParams: any = {
      payment_method_types: ['card', 'link'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              // The buyer reads this on Stripe's page, so it is written
              // to them. The print instruction rides on the order row.
              name: `${shirt.name} tee · ${size} · #${shirtNumber}`,
              description: `Another shirt with your number, #${shirtNumber}, on the back. Same kid. Printed to order.`,
            },
            unit_amount: shirt.price * 100,
          },
          quantity: 1,
        },
      ],
      shipping_options: [
        {
          shipping_rate_data: {
            type: 'fixed_amount' as const,
            fixed_amount: { amount: 0, currency: 'usd' },
            display_name: 'Free shipping',
          },
        },
      ],
      mode: 'payment',
      // returnTo is safe-guarded: must start with '/' (relative to
      // origin) so a spoofed absolute URL can't hijack the redirect.
      // Falls back to /sponsor which is the historical target used
      // by the SponsorDashboard "Shop Your Number" surface.
      success_url:
        returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//')
          ? `${origin}${returnTo}?repeat_order=1&session_id={CHECKOUT_SESSION_ID}`
          : `${origin}/sponsor?repeat_order=1&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:
        returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//')
          ? `${origin}${returnTo}`
          : `${origin}/sponsor`,
      shipping_address_collection: { allowed_countries: ['US'] },
      metadata,
      // Always save the payment method so future portal purchases stay
      // one-tap.
      payment_intent_data: {
        setup_future_usage: 'off_session' as const,
        metadata,
      },
    };

    // Attach to existing Customer if we have one; otherwise let Stripe
    // create one via customer_creation.
    if (stripeCustomerId) {
      sessionParams.customer = stripeCustomerId;
    } else {
      sessionParams.customer_creation = 'always';
      if (sponsorEmail) sessionParams.customer_email = sponsorEmail;
    }

    const session = await stripe.checkout.sessions.create(sessionParams);

    return NextResponse.json({ sessionId: session.id, url: session.url });
  } catch (error: any) {
    console.error('[Portal Purchase] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to create portal purchase' },
      { status: 500 }
    );
  }
}
