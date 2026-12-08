import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { z } from 'zod';
import {
  STAY_MONTHLY_DOLLARS,
  STAY_TRIAL_DAYS,
  STAY_UPGRADE_ORDER_TYPE,
  STAY_UPGRADE_SESSION_KEY,
  hasStayUpgrade,
  stayUpgradeRefusal,
  type StayRefusal,
} from '@/lib/stay-upgrade';

/*
 * POST /api/shirts/add-stay  { sessionId }
 *
 * The $25 a month, added after the order is paid. The confirmation
 * page (/shirts/success) asks a buyer who checked out without it, and
 * a yes lands here with the paid order's Stripe Checkout Session ID.
 *
 * Nothing from the browser is trusted but that id. Stripe says whether
 * the order is paid, which customer paid it and how old it is
 * (src/lib/stay-upgrade.ts holds the rules), and Stripe says whether
 * that customer already has the monthly for this order. Then we open a
 * second checkout for the monthly alone, on the same customer, first
 * charge 30 days out like the cart's own monthly.
 *
 * Shirt-first holds: the only way in is a paid order from the shop.
 * The Stripe webhook does the rest when the second checkout completes
 * (order_type 'stay_upgrade').
 */

async function getStripe() {
  const StripeModule = (await import('stripe')).default;
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    console.error('[Add Stay] STRIPE_SECRET_KEY is not set');
    throw new Error('Payment system configuration error. Please contact support.');
  }
  return new StripeModule(secretKey, {
    apiVersion: '2025-12-15.clover',
  });
}

const bodySchema = z.object({
  sessionId: z.string().regex(/^cs_[A-Za-z0-9_]+$/, 'Missing order reference.').max(255),
});

const REFUSALS: Record<StayRefusal, { status: number; error: string }> = {
  wrong_order: { status: 400, error: 'That order cannot take a monthly sponsorship here.' },
  not_paid: { status: 400, error: 'That order has not been paid.' },
  has_monthly: { status: 409, error: 'That order already has the $25 a month.' },
  no_customer: { status: 400, error: 'We could not find the card for that order. Email kevin@beanumber.org and we will set it up.' },
  too_old: { status: 400, error: 'That order is too old to add to here. Email kevin@beanumber.org and we will set it up.' },
};

export async function POST(request: NextRequest) {
  try {
    const stripe = await getStripe();

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid request.' },
        { status: 400 }
      );
    }
    const { sessionId } = parsed.data;

    let shirtSession: Stripe.Checkout.Session;
    try {
      shirtSession = await stripe.checkout.sessions.retrieve(sessionId);
    } catch {
      return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    }

    const customerId =
      typeof shirtSession.customer === 'string'
        ? shirtSession.customer
        : shirtSession.customer?.id || null;

    const refusal = stayUpgradeRefusal(
      {
        paymentStatus: shirtSession.payment_status,
        mode: shirtSession.mode,
        orderType: shirtSession.metadata?.order_type,
        customerId,
        createdUnix: shirtSession.created,
        monthlyCount: parseInt(shirtSession.metadata?.monthly_count || '0', 10) || 0,
      },
      Date.now()
    );
    if (refusal || !customerId) {
      const r = REFUSALS[refusal ?? 'no_customer'];
      return NextResponse.json({ error: r.error }, { status: r.status });
    }

    // Already added? Ask Stripe, not our database: the webhook for the
    // first yes may not have landed when a second tab says yes again.
    const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 });
    if (hasStayUpgrade(subs.data.map(s => ({ status: s.status, metadata: s.metadata })), shirtSession.id)) {
      return NextResponse.json(
        { error: 'Your $25 a month is already set up for this order.', alreadyAdded: true },
        { status: 409 }
      );
    }

    const origin = request.headers.get('origin') || 'https://www.beanumber.org';
    const back = `${origin}/shirts/success?session_id=${encodeURIComponent(shirtSession.id)}`;
    const metadata = {
      order_type: STAY_UPGRADE_ORDER_TYPE,
      [STAY_UPGRADE_SESSION_KEY]: shirtSession.id,
      donation_type: 'monthly',
    };

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      payment_method_types: ['card', 'link'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            // Same line the cart shows for its monthly.
            product_data: {
              name: 'Monthly Sponsorship',
              description:
                '$25/month keeps your kid in school, fed, and seen by a doctor. First monthly charge 30 days from today. Cancel anytime.',
            },
            unit_amount: STAY_MONTHLY_DOLLARS * 100,
            recurring: { interval: 'month' },
          },
          quantity: 1,
        },
      ],
      subscription_data: {
        description: 'Be A Number monthly sponsorship',
        trial_period_days: STAY_TRIAL_DAYS,
        metadata,
      },
      // The name the buyer typed on our cart form wins over the cardholder
      // name in the webhook, as it does for the order itself.
      metadata: { ...metadata, customer_name: shirtSession.metadata?.customer_name || '' },
      success_url: `${back}&stayed=1`,
      cancel_url: back,
    });

    return NextResponse.json({ url: session.url });
  } catch (error: unknown) {
    console.error('[Add Stay] Error:', error);
    return NextResponse.json(
      { error: (error instanceof Error && error.message) || 'Failed to create checkout session' },
      { status: 500 }
    );
  }
}
