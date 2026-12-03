/**
 * POST /api/admin/fulfillment/backfill-addresses
 *
 * Fills in the shipping address on unshipped shirt rows that came in
 * without one. Each row carries the Stripe Checkout Session id it came
 * from; we ask Stripe for that session and copy the address the buyer
 * typed. Rows with no session id, or whose session has no street
 * address either, are left alone and listed in the answer.
 *
 * Why it exists: from the Stripe API upgrade until 2026-12-03 the
 * webhook read the address from a field Stripe no longer fills (see
 * src/lib/stripe-shipping.ts), so those rows landed with a zip code
 * and nothing else.
 *
 * Idempotent: only touches rows that still have no street address.
 * ?dry=1 reports what it would write without writing.
 *
 * Auth: admin cookie or X-Admin-Token.
 */

import { NextRequest, NextResponse } from 'next/server';
import { and, eq, isNull, or } from 'drizzle-orm';
import { verifyAdminToken } from '@/lib/auth';
import { db } from '@/lib/db/client';
import { fulfillments } from '@/lib/db/schema';
import { isShippable, shippingFromSession } from '@/lib/stripe-shipping';

export const maxDuration = 60;

async function getStripe() {
  const StripeModule = (await import('stripe')).default;
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) throw new Error('STRIPE_SECRET_KEY not set');
  return new StripeModule(secretKey, { apiVersion: '2025-12-15.clover' });
}

interface RowResult {
  id: string;
  buyerName: string | null;
  sessionId: string | null;
  outcome: 'filled' | 'would_fill' | 'no_session' | 'no_address_at_stripe' | 'error';
  city?: string;
  state?: string;
  error?: string;
}

export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const dryRun = request.nextUrl.searchParams.get('dry') === '1';

  const rows = await db
    .select({
      id: fulfillments.id,
      buyerName: fulfillments.buyerName,
      shipName: fulfillments.shipName,
      sessionId: fulfillments.stripeSessionId,
    })
    .from(fulfillments)
    .where(
      and(
        eq(fulfillments.shipping, 'Not Shipped'),
        or(isNull(fulfillments.shipStreet1), eq(fulfillments.shipStreet1, '')),
      ),
    );

  const stripe = rows.some(r => r.sessionId) ? await getStripe() : null;
  // Several shirts in one cart share a session: ask Stripe once per session.
  const sessionCache = new Map<string, ReturnType<typeof shippingFromSession> | Error>();
  const results: RowResult[] = [];

  for (const row of rows) {
    if (!row.sessionId || !stripe) {
      results.push({ id: row.id, buyerName: row.buyerName, sessionId: null, outcome: 'no_session' });
      continue;
    }

    let shipping = sessionCache.get(row.sessionId);
    if (!shipping) {
      try {
        const session = await stripe.checkout.sessions.retrieve(row.sessionId);
        shipping = shippingFromSession(session);
      } catch (err) {
        shipping = err instanceof Error ? err : new Error(String(err));
      }
      sessionCache.set(row.sessionId, shipping);
    }

    if (shipping instanceof Error) {
      results.push({ id: row.id, buyerName: row.buyerName, sessionId: row.sessionId, outcome: 'error', error: shipping.message });
      continue;
    }

    const a = shipping.address;
    if (!isShippable(a) || !a) {
      results.push({ id: row.id, buyerName: row.buyerName, sessionId: row.sessionId, outcome: 'no_address_at_stripe' });
      continue;
    }

    if (!dryRun) {
      await db
        .update(fulfillments)
        .set({
          shipName: row.shipName || shipping.name || row.buyerName,
          shipStreet1: a.line1 || null,
          shipStreet2: a.line2 || null,
          shipCity: a.city || null,
          shipState: a.state || null,
          shipZip: a.postal_code || null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(fulfillments.id, row.id),
            or(isNull(fulfillments.shipStreet1), eq(fulfillments.shipStreet1, '')),
          ),
        );
    }
    results.push({
      id: row.id,
      buyerName: row.buyerName,
      sessionId: row.sessionId,
      outcome: dryRun ? 'would_fill' : 'filled',
      city: a.city,
      state: a.state,
    });
  }

  return NextResponse.json({
    dryRun,
    checked: rows.length,
    filled: results.filter(r => r.outcome === 'filled' || r.outcome === 'would_fill').length,
    results,
  });
}
