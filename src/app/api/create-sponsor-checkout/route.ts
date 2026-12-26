import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { z } from 'zod';
import { getViewerEmail } from '@/lib/sponsor-session';
import { resolveShirtNumberForClaim } from '@/lib/claim-resolve';
import {
  findSponsorshipForEmailAndChild,
  findSponsorshipForEmailAndClaimedNumber,
  getOwnSponsorshipRows,
} from '@/lib/db/queries';
import { paysForKidByNumber, stayForKidInRows } from '@/lib/stay-for-kid';
import { CANONICAL_ROSTER_MAX } from '@/lib/roster-config';
import {
  CHECKOUT_BROWSER_COOKIE,
  CHECKOUT_BROWSER_COOKIE_PATH,
  CHECKOUT_BROWSER_METADATA_KEY,
  alreadySponsoringMessage,
  isPayingRow,
  newCheckoutBrowserKey,
  subscriptionIsForChild,
} from '@/lib/sponsor-checkout-guard';

/*
 * Gate per the Number-is-identity model: every sponsorship must
 * trace back to a Number. The caller is either (a) a signed-in
 * sponsor (signed sponsor_session cookie, read via getViewerEmail()
 * in POST below), or (b) a freshly-finished shirt buyer in the §2
 * one-tap conversion window (existingCustomerId + buyerEmail handed
 * across by the /[N] page). Cold-direct sponsorship without a Number
 * is no longer supported — see core_model.md §0b.
 */

async function getStripe() {
  const StripeModule = (await import('stripe')).default;
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    console.error('[Sponsor Checkout] STRIPE_SECRET_KEY is not set');
    throw new Error('Payment system configuration error. Please contact support.');
  }
  return new StripeModule(secretKey, {
    apiVersion: '2025-12-15.clover',
  });
}

const SPONSORSHIP_AMOUNT = 25; // $25/month per child

export async function POST(request: NextRequest) {
  try {
    const stripe = await getStripe();

    const sponsorSchema = z.object({
      childRecordId: z.string().min(1, 'Missing child identifier.'),
      childId: z.string().optional().default(''),
      childDisplayName: z.string().max(255).optional().default(''),
      email: z.string().email().optional().or(z.literal('')),
      name: z.string().max(255).optional().default(''),
      referringShirtSessionId: z.string().optional().default(''),
      // Memo §2 one-tap: when /children/[number] resolves the visitor as
      // a known shirt buyer (via the ban_buyer_session cookie tied to a
      // Donation matched to this same child), the page passes the existing
      // Stripe Customer ID and buyer email so we attach the saved
      // payment method to the new subscription session.
      existingCustomerId: z.string().optional(),
      buyerEmail: z.string().email().optional().or(z.literal('')),
      // Path the user should land on if they cancel out of Stripe.
      // Set by callers that have meaningful context to preserve
      // (MeetSponsorButton sends /meet/[childId] so the user lands
      // back on the kid they were about to sponsor instead of the
      // generic browse grid). Must be a same-origin path — we
      // validate before using.
      //
      // Regex rejects:
      //   - protocol-relative paths like "//evil.com/x" (would be
      //     safe after origin prepending but defensive belt-and-
      //     suspenders against future code changes that drop the
      //     origin)
      //   - paths with whitespace (URL injection cleanup)
      //   - non-/ start
      returnPath: z
        .string()
        .max(200)
        .regex(/^\/[^/\s][^\s]*$|^\/$/, 'returnPath must be an absolute same-origin path')
        .optional(),
      // The shirt number of the /children/[N] page the sponsor button
      // was pressed on. Two jobs (Kevin, 2026-08-02 — "cant we take
      // them to the payment page and use the email they enter to
      // claim the number?"):
      //   1. AUTH: presence of a number-page context satisfies the
      //      shirt-first rule for anonymous checkout — the visitor is
      //      standing on a Number, which is the thing sponsorships
      //      must trace to. Cold-direct (no session, no number) still
      //      401s to /shirts.
      //   2. CLAIM: rides checkout metadata; the Stripe webhook uses
      //      the email the payer enters at checkout to claim this
      //      number (guarded server-side against numbers already
      //      claimed by a different email — those payers become
      //      co-sponsors of the kid, and the number stays exclusive).
      shirtNumber: z.number().int().positive().optional(),
      // The number of the /children/[N] page a SIGNED-IN viewer
      // pressed the button on. Unlike shirtNumber it claims nothing:
      // it only says where to send them back (cancel, and the link
      // on the thank-you page and in the welcome email). Checked
      // against the kid below before it is trusted.
      pageNumber: z.number().int().positive().optional(),
    });

    const parsed = sponsorSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map(i => i.message).join('; ') },
        { status: 400 }
      );
    }
    const { childRecordId, childId, childDisplayName, email, name, referringShirtSessionId, existingCustomerId, buyerEmail, returnPath, shirtNumber, pageNumber } = parsed.data;

    // Number-is-identity gate. A sponsor-checkout request must carry
    // one of three proofs it traces to a Number:
    //   (a) a signed-in sponsor session,
    //   (b) the §2 one-tap shirt-buyer context, or
    //   (c) a shirtNumber — the caller is a kid page /children/[N],
    //       and the webhook will claim that number with the payer's
    //       checkout email (Kevin's 2026-08-02 direct-pay funnel; the
    //       page IS the number, so the trace-to-a-Number rule holds).
    // Cold-direct with none of the three still 401s to /shirts.
    const oneTapContext =
      Boolean(existingCustomerId && existingCustomerId.startsWith('cus_')) &&
      Boolean(buyerEmail && buyerEmail.length > 0);
    // Signed-in viewer's email — also used below to lock Stripe's
    // email field to the session identity, so the webhook files the
    // sponsorship under the same email the site knows them by.
    const sessionEmail = await getViewerEmail();
    if (!oneTapContext && !sessionEmail && !shirtNumber) {
      return NextResponse.json(
        {
          error:
            'Sponsorships must be attached to a Number. Get a Shirt or sign in with the email tied to your Number first.',
          redirect: '/shirts',
        },
        { status: 401 }
      );
    }

    // When a shirtNumber rides the request, the SERVER resolves which
    // kid it belongs to and overrides whatever the client sent —
    // found in the 2026-08-02 double check: a hand-crafted POST with
    // a fabricated childRecordId + any number produced a real Stripe
    // session for a kid that doesn't exist. On the money path the
    // browser doesn't get a vote on identity. This also upgrades
    // cycle-number rows: the resolver hands back the canonical kid's
    // real ids, so the webhook binds the sponsorship to the actual
    // child row instead of a synthetic legacy id.
    let effChildRecordId = childRecordId;
    let effChildId = childId;
    let effChildDisplayName = childDisplayName;
    if (shirtNumber) {
      const identity = await resolveShirtNumberForClaim(shirtNumber);
      if (!identity || identity.reservedForAuction) {
        return NextResponse.json(
          { error: 'That Number isn’t in circulation.' },
          { status: 400 }
        );
      }
      effChildRecordId = identity.canonicalRow.id;
      effChildId = identity.canonicalRow.childId ?? identity.childIdLegacy;
      effChildDisplayName =
        identity.displayName || identity.firstName || childDisplayName;
    }

    // Which kid page to send them back to. A claim number is already
    // resolved above. A bare pageNumber is only kept when it really is
    // a page for this kid, so a hand-made request cannot put another
    // kid's number in the welcome email.
    let returnNumber: number | null = shirtNumber ?? null;
    if (!returnNumber && pageNumber) {
      try {
        const pageIdentity = await resolveShirtNumberForClaim(pageNumber);
        if (pageIdentity && pageIdentity.canonicalRow.id === effChildRecordId) {
          returnNumber = pageNumber;
        }
      } catch (err) {
        console.warn('[Sponsor Checkout] page number check failed:', err);
      }
    }

    // One monthly per person per kid. Without this a sponsor who
    // presses the button again (back button, second tab, the ask
    // still on the page before the payment has been recorded) starts
    // a second $25 a month for the same kid. Two looks: our own
    // records, then Stripe itself for a payment that landed seconds
    // ago. Only possible when we know who is asking; a signed-out
    // payer types their email at Stripe. A failed look never blocks
    // a real sponsorship.
    //
    // The email must be one the caller has proven, which means the
    // signed-in session. A bare email in the request is never looked
    // up, or anyone could ask "does this address sponsor this kid?"
    // and read the answer off the reply. A one-tap buyer is covered by
    // the Stripe look on their own customer id.
    const provenEmail = sessionEmail || '';
    if (provenEmail || oneTapContext) {
      let already = false;
      // Two separate tries: a failed look at our records must not
      // skip the look at Stripe.
      if (provenEmail) {
        try {
          const row = await findSponsorshipForEmailAndChild(provenEmail, {
            id: effChildRecordId,
            childId: effChildId,
          });
          already = isPayingRow(row);
          if (!already) {
            // The Stay that came with their shirt already pays for
            // this kid (src/lib/stay-for-number.ts): they hold the
            // number on a $0 row and pay on a row with no kid on it.
            // Our records show no monthly for the kid, so without this
            // look a second $25 a month would start.
            const own = await getOwnSponsorshipRows(provenEmail);
            already =
              !!(await stayForKidInRows(own, {
                recordId: effChildRecordId,
                shirtNumber: returnNumber,
              })) ||
              // A monthly claimed on a number past the roster names the
              // kid only by that number. The look by kid id above does
              // not find it from the kid's roster page or /meet.
              (await paysForKidByNumber(own, effChildRecordId));
          }
        } catch (err) {
          console.warn('[Sponsor Checkout] already-sponsoring record look failed:', err);
        }
      }
      if (!already) {
        try {
          const customerIds = oneTapContext
            ? [existingCustomerId as string]
            : (await stripe.customers.list({ email: provenEmail, limit: 5 })).data.map(c => c.id);
          for (const customer of customerIds) {
            const subs = await stripe.subscriptions.list({ customer, status: 'active', limit: 20 });
            if (subs.data.some(sub => subscriptionIsForChild(sub.metadata, effChildRecordId))) {
              already = true;
              break;
            }
          }
        } catch (err) {
          console.warn('[Sponsor Checkout] already-sponsoring Stripe look failed (letting it through):', err);
        }
      }
      if (already) {
        return NextResponse.json(
          {
            error: alreadySponsoringMessage(effChildDisplayName),
            alreadySponsoring: true,
          },
          { status: 409 }
        );
      }
    }

    // The page the thank-you page and the welcome email link back to,
    // for a checkout that claims no number. Backing out of payment can
    // return to any kid page (returnNumber), but a link that says
    // "your kid's page" has to be a page that will know them. A number
    // above the roster is one shirt's own page and knows only the
    // email that holds that number, so it is linked only for its
    // holder. A roster number is the kid's own page and knows every
    // sponsor of that kid.
    let pageLinkNumber: number | null = null;
    if (!shirtNumber && returnNumber) {
      if (returnNumber <= CANONICAL_ROSTER_MAX) {
        pageLinkNumber = returnNumber;
      } else if (sessionEmail) {
        try {
          if (await findSponsorshipForEmailAndClaimedNumber(sessionEmail, returnNumber)) {
            pageLinkNumber = returnNumber;
          }
        } catch (err) {
          console.warn('[Sponsor Checkout] page link check failed:', err);
        }
      }
    }

    // Attribution breadcrumb. When a sponsor arrives via the shirt success
    // page, we thread the original shirt checkout session id here so the
    // retention dashboard can tie the subscription back to the exact shirt
    // purchase that led to it (not just customer id or email, which are
    // unreliable when buyers use guest checkout or different emails).
    const shirtSessionRef = referringShirtSessionId.startsWith('cs_')
      ? referringShirtSessionId
      : '';

    const origin = request.headers.get('origin') || 'https://www.beanumber.org';

    // Memo §2 one-tap: prefer attaching the existing Stripe Customer
    // (saved payment method + Link session) over a fresh customer_email
    // entry. Stripe rejects sessions that set BOTH `customer` and
    // `customer_email`, so the two are mutually exclusive.
    const hasExistingCustomer = Boolean(existingCustomerId && existingCustomerId.startsWith('cus_'));
    const browserKey = newCheckoutBrowserKey();
    const sessionConfig: Stripe.Checkout.SessionCreateParams = {
      payment_method_types: ['card', 'link'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: `Sponsor ${effChildDisplayName || 'a child'} / Be A Number`,
              description: `Monthly sponsorship of ${effChildDisplayName || 'a child in Northern Uganda'}. Supports school, meals, medical care, and mentorship at the campus. Cancel anytime.`,
            },
            unit_amount: SPONSORSHIP_AMOUNT * 100,
            recurring: { interval: 'month' },
          },
          quantity: 1,
        },
      ],
      mode: 'subscription',
      // Back through /api/sponsor/after-checkout, which signs a brand-new
      // sponsor in and then shows /sponsor/welcome.
      success_url: `${origin}/api/sponsor/after-checkout?session_id={CHECKOUT_SESSION_ID}`,
      // Cancel returns to the caller's preserved context (e.g.
      // /meet/[childId]) when provided, then to the kid page the
      // button was pressed on, and only then to the shop. Someone who
      // backs out of paying should land back with the kid, not in a
      // store. Schema validation already ensured returnPath is a
      // same-origin absolute path.
      cancel_url: `${origin}${returnPath || (returnNumber ? `/children/${returnNumber}` : '/shirts')}`,
      ...(hasExistingCustomer
        ? { customer: existingCustomerId as string }
        : {
            // Signed-in viewers get their session email locked into
            // Stripe (customer_email renders read-only) so the
            // webhook can't file the sponsorship under a second
            // identity. Anonymous number-page payers enter their
            // email at Stripe — that entry IS their identity, and
            // the webhook claims the number with it.
            customer_email:
              email || buyerEmail || sessionEmail || undefined,
          }),
      billing_address_collection: 'required',
      custom_fields: [
        {
          key: 'organization',
          label: {
            type: 'custom',
            custom: 'Organization Name (if applicable)',
          },
          type: 'text',
          optional: true,
        },
        {
          key: 'referral',
          label: {
            type: 'custom',
            custom: 'How did you hear about us?',
          },
          type: 'text',
          optional: true,
        },
      ],
      metadata: {
        order_type: 'sponsorship',
        child_record_id: effChildRecordId,
        child_id: effChildId || '',
        child_display_name: effChildDisplayName || '',
        sponsor_name: name || '',
        donation_type: 'monthly',
        referring_shirt_session_id: shirtSessionRef,
        // Webhook claims this number with the payer's email (guarded
        // against numbers already claimed by another email).
        claim_shirt_number: shirtNumber ? String(shirtNumber) : '',
        // The kid page they came from, when it will know them
        // (pageLinkNumber above). Claims nothing; the thank-you page
        // and the welcome email link back to it.
        page_shirt_number: pageLinkNumber ? String(pageLinkNumber) : '',
        // Hash of a key only this browser holds (cookie set below).
        // /api/sponsor/after-checkout signs a new sponsor in only for
        // the browser that started the checkout.
        [CHECKOUT_BROWSER_METADATA_KEY]: browserKey.hash,
      },
      subscription_data: {
        metadata: {
          order_type: 'sponsorship',
          child_record_id: effChildRecordId,
          child_id: effChildId || '',
          child_display_name: effChildDisplayName || '',
          donation_type: 'monthly',
          amount: SPONSORSHIP_AMOUNT.toString(),
          referring_shirt_session_id: shirtSessionRef,
        },
      },
    };

    const session = await stripe.checkout.sessions.create(sessionConfig);

    const res = NextResponse.json({ sessionId: session.id, url: session.url });
    res.cookies.set(CHECKOUT_BROWSER_COOKIE, browserKey.key, {
      httpOnly: true,
      secure: true,
      // Lax: the trip back from Stripe is a plain link, which Lax allows.
      sameSite: 'lax',
      maxAge: 60 * 60,
      path: CHECKOUT_BROWSER_COOKIE_PATH,
    });
    return res;
  } catch (error: any) {
    console.error('[Sponsor Checkout] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to create checkout session' },
      { status: 500 }
    );
  }
}
