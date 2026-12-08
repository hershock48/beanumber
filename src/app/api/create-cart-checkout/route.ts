import { NextRequest, NextResponse } from 'next/server';
import { itemsJsonMetadata } from '@/lib/items-meta';
import { z } from 'zod';
import {
  canApplyPromoToCart,
  discountedAmountCents,
} from '@/lib/promo-codes';
import { isFreeShippingWindowActive } from '@/lib/free-shipping-window';
import { getProduct, isPurchasable } from '@/lib/products';
import { shippingDollarsFor } from '@/lib/shipping';
import { cartLeaders, settleCart } from '@/lib/shared-numbers';
import { getViewerEmail } from '@/lib/sponsor-session';
import { isActiveMonthlySponsor } from '@/lib/db/queries';
import { CustomNumberUnavailableError, attachHoldToSession, holdNextNumbers, releaseHold, type Hold } from '@/lib/shirt-numbers';
import { CUSTOM_NUMBER_PREMIUM, canPickNumber, customNumberMessage, formatShirtNumber } from '@/lib/custom-numbers';
import { GIFT_NOTE_FIELD, GIFT_NOTE_MAX } from '@/lib/printful/orders-copy';
import type Stripe from 'stripe';

async function getStripe() {
  const StripeModule = (await import('stripe')).default;
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    console.error('[Cart Checkout] STRIPE_SECRET_KEY is not set');
    throw new Error('Payment system configuration error. Please contact support.');
  }
  return new StripeModule(secretKey, {
    apiVersion: '2025-12-15.clover',
  });
}

// The monthly sponsorship line is always $25 whatever the garment cost.
const SHIRT_PRICE = 25;

// Products, colors, sizes and prices come from src/lib/products.ts; a
// line the catalog does not know is rejected below with a 400. Sizes
// are stored as literal strings ("Youth S") so display everywhere reads
// clean without a translation layer.
const cartItemSchema = z
  .object({
    shirtId: z.string().min(1).max(40),
    size: z.string().min(1).max(20),
    color: z.string().min(1).max(40),
    continueMonthly: z.boolean().optional().default(false),
    // A number the buyer picked (src/lib/custom-numbers.ts). Checked
    // against the rules below and held with the checkout.
    customNumber: z.number().int().min(1).max(99999).optional(),
  })
  .refine(item => isPurchasable(item.shirtId, item.color, item.size), {
    message: 'That product, color, or size is not available.',
  });

const cartSchema = z.object({
  items: z
    .array(cartItemSchema)
    .min(1)
    .max(10, 'An order holds up to 10 pieces. Take one out, or place a second order.'),
  email: z.string().email().optional().or(z.literal('')),
  name: z.string().max(255).optional().default(''),
  ref_code: z.string().max(50).optional().default(''),
  // Promo code is validated server-side against the SAME helper the
  // cart context uses, so an out-of-date client cart can&rsquo;t bypass
  // the shirt-only rule. Trimmed + uppercased before validation.
  promo_code: z.string().max(50).optional().default(''),
  // The buyer's earlier checkout in this tab, if they came back and
  // went again. Its page is closed and its held numbers come straight
  // back to this checkout.
  previous_session_id: z.string().max(200).optional().default(''),
});

/** "#0318", "#0318 and #0319", "#0318, #0319 and #0320". */
function heldNumbersText(numbers: number[]): string {
  const labels = numbers.map(n => `#${String(n).padStart(4, '0')}`);
  return labels.length <= 1 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

export async function POST(request: NextRequest) {
  try {
    const parsed = cartSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map(i => i.message).join('; ') },
        { status: 400 }
      );
    }

    const { email, name, ref_code, promo_code, previous_session_id } = parsed.data;
    // A sticker bought with another piece carries that piece's number,
    // so the $25 a month and a picked number go on that piece, never on
    // the sticker (src/lib/shared-numbers.ts). The cart already shows it
    // this way; this holds an out-of-date cart to the same rule.
    const items = settleCart(parsed.data.items);

    // Picked numbers: Printful pieces with the $25 a month only, one
    // piece per number, and only while CUSTOM_NUMBERS_ON.
    const wantedNumbers: number[] = [];
    for (const item of items) {
      if (item.customNumber == null) continue;
      const p = getProduct(item.shirtId);
      if (!canPickNumber({ fulfillment: p?.fulfillment, continueMonthly: item.continueMonthly })) {
        return NextResponse.json(
          { error: 'Picking a number comes with the $25 a month on that piece.' },
          { status: 400 }
        );
      }
      if (wantedNumbers.includes(item.customNumber)) {
        return NextResponse.json(
          { error: `${formatShirtNumber(item.customNumber)} is in your cart twice. Each number goes on one piece.` },
          { status: 400 }
        );
      }
      wantedNumbers.push(item.customNumber);
    }

    // After the cart checks out, so a bad cart never reaches Stripe.
    const stripe = await getStripe();
    const origin = request.headers.get('origin') || 'https://www.beanumber.org';

    const hasMonthlyForPromo = items.some(i => i.continueMonthly);
    // Server-side promo validation. Mirrors the cart context: if the
    // raw code is set, run it through canApplyPromoToCart against the
    // current cart shape. The result drives both the discounted
    // unit_amount on shirt line items AND a metadata breadcrumb so we
    // can audit redemptions later. Rejection is silent here — the
    // server keeps the cart total at full price and the client&rsquo;s
    // inline reason banner already told the user why. We don&rsquo;t hard-
    // error because that would block a checkout the cart context is
    // already showing at full price; the user already agreed to it.
    const promoResult = promo_code
      ? canApplyPromoToCart(promo_code, { hasMonthly: hasMonthlyForPromo })
      : null;
    const appliedPromo =
      promoResult && promoResult.ok ? promoResult.code : null;
    /**
     * unit_amount in cents for a line item: the catalog price, reduced
     * by the promo when one applies. Stripe wants integer cents.
     */
    const unitAmountFor = (productId: string): number => {
      const price = (getProduct(productId)?.price ?? SHIRT_PRICE) * 100;
      return appliedPromo ? discountedAmountCents(price, appliedPromo.percentOff) : price;
    };
    const lineName = (item: (typeof items)[number]): string => {
      const p = getProduct(item.shirtId);
      if (!p) return `${item.shirtId} · ${item.size}`;
      // Tees are one product per colorway ("Onyx tee · L"); other
      // pieces name themselves, the color when there is a choice, and
      // the size when there is more than one ("Hoodie · Navy · L",
      // "Mug · 11 oz", "Ornament").
      if (p.garment === 'tee' && p.colors.length === 1) return `${p.name} tee · ${item.size}`;
      return [p.name, p.colors.length > 1 ? item.color : null, p.sizes.length > 1 || item.size !== 'One size' ? item.size : null]
        .filter(Boolean)
        .join(' · ');
    };
    const lineDescription = (item: (typeof items)[number]): string => {
      const p = getProduct(item.shirtId);
      return p?.fulfillment === 'printful'
        ? 'Be A Number. Printed to order with a unique number that connects you to a real child.'
        : 'Be A Number heavyweight tee. Your shirt number connects you to a real child.';
    };

    // Per-item metadata for the webhook (so it can build Fulfillment
    // and (when monthly) Sponsorship rows).
    //
    // Compact shape — Stripe caps each metadata VALUE at 500 chars,
    // and this whole array serializes into one string. `n` (name) is
    // derivable from `s` (product id) on the webhook side, so it is
    // omitted. `c` (color) is sent only for products with more than
    // one color; the tees are one product per colorway. A long cart
    // of multi-color pieces can still pass it, so the string is split
    // across keys (src/lib/items-meta.ts).
    const itemsMeta = items.map((item, i) => {
      const p = getProduct(item.shirtId);
      return {
        i: i,
        s: item.shirtId,
        ...(p && p.colors.length > 1 ? { c: item.color } : {}),
        z: item.size,
        m: item.continueMonthly ? 1 : 0,
        // `n` is taken: older sessions used it for the name.
        ...(item.customNumber != null ? { k: item.customNumber } : {}),
      };
    });

    const hasMonthly = items.some(i => i.continueMonthly);
    const monthlyCount = items.filter(i => i.continueMonthly).length;

    // Shipping: one flat price, free for sponsors. The rule lives in
    // src/lib/shipping.ts so the cart preview shows the same number.
    // A signed-in buyer who already sponsors monthly ships free; a
    // lookup failure falls back to the flat price rather than block
    // the checkout.
    const viewerEmail = await getViewerEmail();
    let isMonthlySponsor = false;
    if (viewerEmail) {
      try {
        isMonthlySponsor = await isActiveMonthlySponsor(viewerEmail);
      } catch (err) {
        console.error('[Cart Checkout] sponsor lookup failed', err);
      }
    }
    const shippingDollars = shippingDollarsFor({
      itemCount: items.length,
      startsSponsorship: hasMonthly,
      isMonthlySponsor,
      freeWindow: isFreeShippingWindowActive(),
    });
    const shippingOptions = [
      {
        shipping_rate_data: {
          type: 'fixed_amount' as const,
          fixed_amount: { amount: shippingDollars * 100, currency: 'usd' },
          display_name:
            shippingDollars === 0
              ? isMonthlySponsor
                ? 'Free shipping for sponsors'
                : 'Free shipping'
              : 'Standard shipping (USPS)',
        },
      },
    ];

    const metadata: Record<string, string> = {
      order_type: 'cart',
      item_count: String(items.length),
      monthly_count: String(monthlyCount),
      // Split across items_json_2... when a long cart passes 500 chars.
      ...itemsJsonMetadata(JSON.stringify(itemsMeta)),
      customer_name: name || '',
      ...(ref_code ? { ref_code } : {}),
      // Audit trail for the redemption: what code was applied, how
      // much came off. Helps Kevin reconcile FB-comment-driven
      // checkouts later without re-pulling Stripe.
      ...(appliedPromo
        ? {
            promo_code: appliedPromo.code,
            promo_percent_off: String(appliedPromo.percentOff),
          }
        : {}),
    };

    // ── Number hold ──────────────────────────────────────────────
    // Printful pieces get their number at order time. While the buyer
    // is on the checkout page, the numbers their pieces will get are
    // held for them (src/lib/shirt-numbers.ts), so two buyers paying
    // at once never collide and the page can name the number. The
    // checkout page closes when the hold ends. In-house tees come off
    // a pile, so they hold nothing. A hold that cannot be made (no
    // Active batch, migration 0022 not applied) never blocks checkout:
    // the order still gets the next free number when it is paid.
    // A sticker that follows another piece needs no number of its own.
    const leaders = cartLeaders(items);
    const printfulCount = items.filter((i, at) => getProduct(i.shirtId)?.fulfillment === 'printful' && leaders[at] == null).length;
    const previousSession = /^cs_[A-Za-z0-9_]+$/.test(previous_session_id) ? previous_session_id : null;
    if (previousSession) {
      // Close the earlier page so it can't be paid with numbers this
      // checkout is about to take. Already paid or expired is fine.
      try {
        const prev = await stripe.checkout.sessions.retrieve(previousSession);
        if (prev.status === 'open') await stripe.checkout.sessions.expire(previousSession);
      } catch (err) {
        console.warn('[Cart Checkout] could not close the earlier checkout', err instanceof Error ? err.message : err);
      }
    }
    let hold: Hold | null = null;
    if (printfulCount > 0) {
      try {
        hold = await holdNextNumbers(printfulCount - wantedNumbers.length, previousSession, wantedNumbers);
      } catch (err) {
        if (err instanceof CustomNumberUnavailableError) {
          return NextResponse.json(
            { error: customNumberMessage(err.shirtNumber, err.verdict, err.lo, err.hi), customNumber: err.shirtNumber },
            { status: 409 }
          );
        }
        console.error('[Cart Checkout] number hold failed, continuing without one', err);
      }
    }
    // A pick that could not be held could be lost to another buyer, and
    // it was paid for. Refuse it rather than take the money.
    if (wantedNumbers.length > 0 && !hold) {
      return NextResponse.json(
        { error: 'Picking a number is closed right now. Take it off and your piece gets the next number up.' },
        { status: 409 }
      );
    }
    if (hold) metadata.held_numbers = hold.numbers.join(',');

    // Asked on both session shapes. The gift note prints on the packing
    // slip above our message (src/lib/printful/orders-copy.ts); in-house
    // boxes show it on Kevin's prep slip so he can write it in by hand.
    const customFields: Stripe.Checkout.SessionCreateParams.CustomField[] = [
      {
        key: 'referral',
        label: { type: 'custom', custom: 'How did you hear about us?' },
        type: 'text',
        optional: true,
      },
      {
        key: GIFT_NOTE_FIELD,
        label: { type: 'custom', custom: 'Gift? Add a note for the box' },
        type: 'text',
        optional: true,
        text: { maximum_length: GIFT_NOTE_MAX },
      },
    ];

    // Shared by both session shapes below. The opt-in box ("keep me
    // updated") is what lets the abandoned-checkout email go out.
    const sessionExtras = {
      consent_collection: { promotions: 'auto' as const },
      ...(hold
        ? {
            expires_at: Math.floor(new Date(hold.checkoutExpiresAt).getTime() / 1000),
            custom_text: {
              submit: {
                message: `${heldNumbersText(hold.numbers)} ${hold.numbers.length === 1 ? 'is' : 'are'} held for you for the next 30 minutes. When your order arrives, enter the number at beanumber.org to meet the kid behind it.`,
              },
            },
          }
        : {}),
    };

    // Stripe may refuse the opt-in box on some accounts. A refused
    // extra must never cost a sale, so try once more without it.
    const createSession = async (params: Stripe.Checkout.SessionCreateParams) => {
      try {
        return await stripe.checkout.sessions.create(params);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!/consent/i.test(message)) throw err;
        console.warn('[Cart Checkout] Stripe refused consent_collection, retrying without it:', message);
        const { consent_collection: _omit, ...rest } = params;
        void _omit;
        return await stripe.checkout.sessions.create(rest);
      }
    };

    // Two shapes depending on whether the cart contains a monthly opt-in.
    //
    // 1) No monthly  → payment-mode session. Shirts charged once. Card
    //                  saved off-session via setup_future_usage so the
    //                  buyer can convert later from /[number] in one tap.
    //
    // 2) Any monthly → subscription-mode session. Each +monthly shirt
    //                  becomes TWO line items: a one-time shirt line
    //                  (charged today, $25, shipped) plus a recurring
    //                  $25/mo sponsorship line. The subscription gets
    //                  `trial_period_days: 30` so the first sponsorship
    //                  charge fires 30 days from checkout — the buyer
    //                  pays $25 today (for the shirt) and $25/mo from
    //                  day 30 onward. Same total over time as the old
    //                  &ldquo;today is month one&rdquo; framing, but Stripe can now
    //                  cleanly attach shipping to the one-time line
    //                  instead of trying (and failing) to attach it to
    //                  a recurring line with an inline product. The
    //                  failure mode this fixes: Ronna Whitaker reported
    //                  June 16, 2026 that Stripe Checkout pops a
    //                  shipping error mid-checkout for shirt+monthly
    //                  carts. Inline products via price_data default to
    //                  non-shippable, and Stripe rejects shipping on
    //                  a recurring item it can&rsquo;t verify is shippable.
    //                  Splitting the line items removes the ambiguity.

    let session: Stripe.Checkout.Session;
    try {
    if (hasMonthly) {
      // Build flattened line items: one one-time shirt line per item,
      // plus one recurring sponsorship line per item.continueMonthly.
      // flatMap so a cart with mixed shirt-only + shirt+monthly stays
      // a clean array. Discounts (when applicable per the promo rules)
      // apply only to shirt one-time lines — never to recurring.
      const lineItems = items.flatMap(item => {
        const shirtLine = {
          price_data: {
            currency: 'usd' as const,
            product_data: {
              name: lineName(item),
              description: lineDescription(item),
            },
            unit_amount: unitAmountFor(item.shirtId),
          },
          quantity: 1,
        };
        // A picked number is its own one-time line, never discounted.
        const numberLine =
          item.customNumber != null
            ? [
                {
                  price_data: {
                    currency: 'usd' as const,
                    product_data: {
                      name: `Your number: ${formatShirtNumber(item.customNumber)}`,
                      description: 'The number you picked, printed on the back of your piece.',
                    },
                    unit_amount: CUSTOM_NUMBER_PREMIUM * 100,
                  },
                  quantity: 1,
                },
              ]
            : [];
        if (!item.continueMonthly) {
          return [shirtLine, ...numberLine];
        }
        // The recurring line is deliberately never discounted — even if
        // a future promo with appliesTo='any-shirt' ships, the monthly
        // is off-limits per Kevin&rsquo;s rule.
        const monthlyLine = {
          price_data: {
            currency: 'usd' as const,
            product_data: {
              name: 'Monthly Sponsorship',
              description:
                "$25/month keeps your kid in school, fed, and seen by a doctor. First monthly charge 30 days from today. Cancel anytime.",
            },
            unit_amount: SHIRT_PRICE * 100,
            recurring: { interval: 'month' as const },
          },
          quantity: 1,
        };
        return [shirtLine, ...numberLine, monthlyLine];
      });

      session = await createSession({
        ...sessionExtras,
        payment_method_types: ['card', 'link'],
        line_items: lineItems,
        // shipping_options is intentionally NOT set on subscription-mode
        // sessions. Per Stripe&rsquo;s docs: &ldquo;Only Checkout Sessions in
        // payment mode support shipping options.&rdquo; This was the actual
        // cause of Ronna Whitaker&rsquo;s blocked checkout on June 16, 2026.
        // shirt+monthly carts get free shipping by policy anyway (the
        // startsSponsorship rule in src/lib/shipping.ts), so the practical effect is zero:
        // no rate selection UI in checkout, address still collected for
        // fulfillment via shipping_address_collection below.
        mode: 'subscription',
        success_url: `${origin}/shirts/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/shirts`,
        customer_email: email || undefined,
        shipping_address_collection: { allowed_countries: ['US'] },
        custom_fields: customFields,
        metadata,
        subscription_data: {
          description:
            monthlyCount === 1
              ? 'Be A Number monthly sponsorship'
              : `${monthlyCount}× Be A Number monthly sponsorship`,
          // 30-day trial so the first sponsorship invoice lands a
          // month after the shirt ships. Today&rsquo;s $25 covers the
          // shirt; $25/mo recurring begins on day 30.
          trial_period_days: 30,
          metadata,
        },
      });
    } else {
      // No monthly opt-in: payment-mode session. Save card off-session
      // for the post-purchase one-tap conversion (Memo §2). All line
      // items are one-time shirts so the promo discount (if applied)
      // hits every one of them at the discounted shirtUnitAmount.
      const lineItems = items.map(item => {
        return {
          price_data: {
            currency: 'usd' as const,
            product_data: {
              name: lineName(item),
              description: lineDescription(item),
            },
            unit_amount: unitAmountFor(item.shirtId),
          },
          quantity: 1,
        };
      });

      session = await createSession({
        ...sessionExtras,
        payment_method_types: ['card', 'link'],
        line_items: lineItems,
        shipping_options: shippingOptions,
        mode: 'payment',
        customer_creation: 'always',
        // Stripe-native promotion codes (e.g. legacy-sponsor free-shirt codes).
        // Payment-mode only — matches the same flag on create-shirt-checkout.
        allow_promotion_codes: true,
        payment_intent_data: {
          setup_future_usage: 'off_session',
          metadata,
        },
        success_url: `${origin}/shirts/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/shirts`,
        customer_email: email || undefined,
        shipping_address_collection: { allowed_countries: ['US'] },
        custom_fields: customFields,
        metadata,
      });
    }

    } catch (err) {
      // The page never opened: give the held numbers straight back.
      if (hold) await releaseHold(hold.holdId).catch(() => {});
      throw err;
    }

    if (hold) {
      try {
        await attachHoldToSession(hold.holdId, session.id);
      } catch (err) {
        // The numbers stay held until the hold runs out; the order
        // still gets the next free number. Not worth failing a sale.
        console.error('[Cart Checkout] could not tie the hold to the session', err);
      }
    }

    return NextResponse.json({
      sessionId: session.id,
      url: session.url,
      held: hold ? { numbers: hold.numbers, expiresAt: hold.checkoutExpiresAt } : null,
    });
  } catch (error: any) {
    console.error('[Cart Checkout] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to create checkout session' },
      { status: 500 }
    );
  }
}
