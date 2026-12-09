/**
 * GET /api/sponsor/after-checkout?session_id=cs_...
 *
 * Where Stripe sends a sponsor back after the $25 a month checkout
 * (create-sponsor-checkout's success_url). It signs a brand-new sponsor
 * in, then shows /sponsor/welcome. Until 2026-12-09 a sponsor who paid
 * without being signed in landed on a page that told them to go sign in
 * by hand, right after giving us money.
 *
 * Who gets signed in here: only a payer we knew nothing about before
 * this payment. The email is whatever was typed at Stripe, and nobody
 * has proven they own it. For a new email that is fine: the account
 * holds only what this payment made. For an email we already knew, a
 * typed email must never open the account, or $25 would buy a way into
 * anyone's letters and billing. Those sponsors get the signed link in
 * the welcome email instead (their inbox is the proof).
 *
 * Every failure falls through to the welcome page with no session. The
 * sponsorship itself is recorded by the webhook, never here.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getViewerEmail, setSponsorSessionCookie } from '@/lib/sponsor-session';
import { freshSponsorPayer, knownBeforeCutoff } from '@/lib/sponsor-checkout-guard';
import { emailOnFileBefore } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get('session_id') || '';
  const sessionId = /^cs_[A-Za-z0-9_]+$/.test(raw) ? raw : '';
  const welcome = new URL('/sponsor/welcome', request.url);
  if (sessionId) welcome.searchParams.set('session_id', sessionId);

  try {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    // Already signed in (as anyone): leave their session alone.
    if (sessionId && secretKey && !(await getViewerEmail())) {
      const StripeModule = (await import('stripe')).default;
      const stripe = new StripeModule(secretKey, { apiVersion: '2025-12-15.clover' });
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const email = freshSponsorPayer(session);
      if (email && !(await emailOnFileBefore(email, knownBeforeCutoff(session.created)))) {
        // No sponsor code yet: the webhook may still be writing the row.
        // The session is keyed on the email; the code is optional.
        await setSponsorSessionCookie(email, '');
      }
    }
  } catch (err) {
    console.warn('[after-checkout] no sign-in:', err instanceof Error ? err.message : err);
  }

  return NextResponse.redirect(welcome);
}
