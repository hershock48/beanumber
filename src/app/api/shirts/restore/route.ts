/**
 * GET /api/shirts/restore?session_id=cs_...: the cart lines of an
 * expired shirt checkout, so /shirts?restore=<id> (the link in the
 * abandoned-checkout email) can put them back in the cart. Returns
 * only products, colors, sizes and the monthly choice: nothing about
 * the buyer.
 */

import { NextRequest, NextResponse } from 'next/server';
import { itemsJsonFromMetadata } from '@/lib/items-meta';
import { itemsFromCheckoutMetadata } from '@/lib/cart-restore';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const sessionId = request.nextUrl.searchParams.get('session_id') || '';
  if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(sessionId)) {
    return NextResponse.json({ items: [] }, { status: 400 });
  }
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) return NextResponse.json({ items: [] }, { status: 500 });

  try {
    const Stripe = (await import('stripe')).default;
    const stripe = new Stripe(secretKey, { apiVersion: '2025-12-15.clover' });
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.status !== 'expired' || session.metadata?.order_type !== 'cart') {
      return NextResponse.json({ items: [] });
    }
    return NextResponse.json({ items: itemsFromCheckoutMetadata(itemsJsonFromMetadata(session.metadata)) });
  } catch (e) {
    console.warn('[shirts/restore] failed:', e instanceof Error ? e.message : e);
    return NextResponse.json({ items: [] }, { status: 404 });
  }
}
