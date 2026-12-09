/**
 * GET /api/sponsor/after-checkout?session_id=cs_...
 *
 * Where Stripe sends a sponsor back after the $25 a month checkout
 * (create-sponsor-checkout's success_url). It signs a brand-new sponsor
 * in, then shows /sponsor/welcome. Until 2026-12-09 a sponsor who paid
 * without being signed in landed on a page that told them to go sign in
 * by hand, right after giving us money.
 *
 * The email is whatever was typed at Stripe, and nobody has proven they
 * own it. So a session is handed out only when all of these hold:
 *
 *   1. This browser started the checkout. It holds a cookie whose hash
 *      rides the checkout. The checkout id alone (address bar, history,
 *      a link someone was sent) opens nothing.
 *   2. We knew nothing about the email before the payment went through.
 *      An email we already knew is never opened by a typed email, or
 *      $25 would buy a way into anyone's letters. Those sponsors get
 *      the signed link in the welcome email (their inbox is the proof).
 *   3. The checkout was started in the last half hour and is paid.
 *
 * And the session lasts one day, not a year. Whoever pays under an
 * email they do not own gets a day in an account that holds only what
 * their own payment made. The year-long session comes from the email
 * link.
 *
 * What is left open, on purpose: if someone starts a checkout and hands
 * the Stripe page to a brand-new person who pays it, the one who
 * started it is signed in as the payer for that day.
 *
 * Every failure falls through to the welcome page with no session. The
 * sponsorship itself is recorded by the webhook, never here.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getViewerEmail, setSponsorSessionCookie } from '@/lib/sponsor-session';
import {
  CHECKOUT_BROWSER_COOKIE,
  CHECKOUT_BROWSER_COOKIE_PATH,
  INSTANT_SESSION_SECONDS,
  browserStartedCheckout,
  freshSponsorPayer,
  paidAt,
} from '@/lib/sponsor-checkout-guard';
import { emailOnFileBefore, getSponsorshipByStripeSubscriptionId } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get('session_id') || '';
  const sessionId = /^cs_[A-Za-z0-9_]+$/.test(raw) ? raw : '';
  const welcome = new URL('/sponsor/welcome', request.url);
  if (sessionId) welcome.searchParams.set('session_id', sessionId);
  const browserKey = request.cookies.get(CHECKOUT_BROWSER_COOKIE)?.value || '';

  try {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    // Already signed in (as anyone): leave their session alone.
    if (sessionId && browserKey && secretKey && !(await getViewerEmail())) {
      const StripeModule = (await import('stripe')).default;
      const stripe = new StripeModule(secretKey, { apiVersion: '2025-12-15.clover' });
      const session = await stripe.checkout.sessions.retrieve(sessionId, {
        expand: ['subscription'],
      });
      const email = freshSponsorPayer(session);
      const paid = paidAt(session);
      if (
        email &&
        paid &&
        browserStartedCheckout(browserKey, session.metadata) &&
        !(await emailOnFileBefore(email, paid.at))
      ) {
        // The sponsor code, when the webhook has already written the
        // row. The session is keyed on the email; the code is optional.
        let code = '';
        try {
          const row = await getSponsorshipByStripeSubscriptionId(paid.subscriptionId);
          if (row && (row.sponsorEmail || '').trim().toLowerCase() === email) {
            code = row.sponsorCode || '';
          }
        } catch {
          // No code is fine.
        }
        await setSponsorSessionCookie(email, code, INSTANT_SESSION_SECONDS);
      }
    }
  } catch (err) {
    console.warn('[after-checkout] no sign-in:', err instanceof Error ? err.message : err);
  }

  const res = NextResponse.redirect(welcome);
  // One use: the same address opened again signs nobody in.
  if (browserKey) {
    res.cookies.set(CHECKOUT_BROWSER_COOKIE, '', {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 0,
      path: CHECKOUT_BROWSER_COOKIE_PATH,
    });
  }
  return res;
}
