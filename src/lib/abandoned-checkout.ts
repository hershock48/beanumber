/**
 * A shirt checkout page expired without a payment.
 *
 * Called by the Stripe webhook on checkout.session.expired. Two jobs:
 *
 *   1. Let go of the numbers the checkout was holding.
 *   2. Send one "your shirt is still in your cart" email, only when
 *      the buyer ticked Stripe's "keep me updated" box (Stripe only
 *      returns their email then), and only if they have not bought
 *      since. The link rebuilds their cart on /shirts
 *      (/shirts?restore=<session id>, read by /api/shirts/restore).
 *
 * Never throws: a failure here must not make Stripe retry forever.
 */

import type Stripe from 'stripe';
import { and, gte, sql } from 'drizzle-orm';
import { db } from './db/client';
import { fulfillments } from './db/schema';
import { sendEmail } from './email';
import { getEmailConfig } from './env';
import { abandonedCheckoutEmail } from './number-emails';
import { releaseHoldsForSession } from './shirt-numbers';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';

export function restoreUrlFor(sessionId: string, siteUrl = SITE_URL): string {
  return `${siteUrl}/shirts?restore=${encodeURIComponent(sessionId)}`;
}

/**
 * Whether this expired session should get the reminder, from the session alone.
 *
 * A page that closed well before its own expiry was closed by
 * create-cart-checkout because the buyer opened a new one: they are
 * checking out right now, so no "still in your cart" email.
 */
export function wantsReminder(
  session: Pick<Stripe.Checkout.Session, 'metadata' | 'consent' | 'customer_details' | 'expires_at'>,
  nowSeconds = Math.floor(Date.now() / 1000)
): string | null {
  if (session.metadata?.order_type !== 'cart') return null;
  if (session.expires_at && nowSeconds < session.expires_at - 60) return null;
  if (session.consent?.promotions !== 'opt_in') return null;
  const email = session.customer_details?.email?.trim();
  return email || null;
}

export async function handleCheckoutSessionExpired(session: Stripe.Checkout.Session): Promise<void> {
  try {
    await releaseHoldsForSession(session.id);
  } catch (e) {
    console.warn('[abandoned-checkout] hold release failed:', e instanceof Error ? e.message : e);
  }

  const email = wantsReminder(session);
  if (!email) return;

  try {
    // Bought since this checkout opened (a second try that went through)? Then no reminder.
    const since = new Date(session.created * 1000);
    const bought = await db
      .select({ id: fulfillments.id })
      .from(fulfillments)
      .where(and(sql`lower(${fulfillments.buyerEmail}) = ${email.toLowerCase()}`, gte(fulfillments.createdAt, since)))
      .limit(1);
    if (bought.length > 0) return;

    const name = session.customer_details?.name || session.metadata?.customer_name || null;
    const { subject, html } = abandonedCheckoutEmail(name, restoreUrlFor(session.id), !!session.metadata?.held_numbers);
    await sendEmail({
      to: { email, name: name || email },
      from: { email: getEmailConfig().fromEmail, name: 'Kevin at Be A Number' },
      subject,
      html,
    });
    console.log('[abandoned-checkout] reminder sent for', session.id);
  } catch (e) {
    console.warn('[abandoned-checkout] reminder failed:', e instanceof Error ? e.message : e);
  }
}
