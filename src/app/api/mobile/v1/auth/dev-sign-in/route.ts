/**
 * POST /api/mobile/v1/auth/dev-sign-in
 *
 * DEV-ONLY endpoint that bypasses Apple/Google verification. Used to
 * preview the mobile app inside Expo Go, which can't run the native
 * expo-apple-authentication module.
 *
 * Gate: only responds when `MOBILE_DEV_AUTH === '1'` is set on the
 * server AND the server is not the live site. Anything else → 404, as
 * if the route doesn't exist.
 *
 * Body: `{ email: string }` — the email to sign in as. Looks up or
 * creates a mobile_users row for that email, mints a JWT, and returns
 * the same shape as /auth/apple / /auth/google.
 *
 * It hands out a session with no password, so it never answers in
 * production, whatever the env var says.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { signMobileToken } from '@/lib/mobile-auth';
import { findOrCreateMobileUser } from '@/lib/mobile-users';
import { logger } from '@/lib/logger';

const schema = z.object({
  email: z.string().email(),
});

export async function POST(request: NextRequest) {
  // Never on the live site, whatever the switch says. This route hands
  // out a session with no password, so it exists for local and preview
  // test drives only.
  // The second test fails closed: a production build that cannot tell it
  // is a preview is treated as the live site.
  const live =
    process.env.VERCEL_ENV === 'production' ||
    (process.env.NODE_ENV === 'production' && process.env.VERCEL_ENV !== 'preview');
  if (process.env.MOBILE_DEV_AUTH !== '1' || live) {
    // Pretend the route doesn't exist. Never respond with details
    // that hint the endpoint is real but disabled.
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid request', issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase().trim();

  // Allowlist gate. MOBILE_DEV_AUTH_EMAILS is a comma-separated list
  // of emails permitted to use the bypass, so that a test server with
  // real data behind it is not an any-account back door.
  // Unset or empty: only the blank test accounts below get in.
  const allowed = (process.env.MOBILE_DEV_AUTH_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
  // dev-*@beanumber.org — the blank test accounts the sign-in
  // screen's "blank account" button mints (date-stamped, e.g.
  // dev-20260721@). Own-domain only, so this can never resolve to a
  // real sponsor's identity; the whole dev route still vanishes with
  // MOBILE_DEV_AUTH before App Store submission.
  const isBlankTestAccount = /^dev-[a-z0-9.-]+@beanumber\.org$/.test(email);
  if (!allowed.includes(email) && !isBlankTestAccount) {
    logger.warn('[mobile-auth/dev] dev sign-in refused (not allowlisted)', {
      email,
    });
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // Fabricate a stable-per-email 'apple_sub' so re-signing in with the
  // same email lands on the same mobile_users row. Prefix so it can't
  // collide with a real Apple sub (which are 44 chars).
  const fakeSub = `dev_${email.replace(/[^a-z0-9]/g, '_').slice(0, 32)}`;

  const { user, hasSponsorships } = await findOrCreateMobileUser({
    provider: 'apple',
    sub: fakeSub,
    email,
  });

  const { token } = signMobileToken({ userId: user.id, email: user.email });

  logger.warn('[mobile-auth/dev] dev sign-in used', { email, userId: user.id });

  return NextResponse.json({
    accessToken: token,
    user: {
      userId: user.id,
      email: user.email,
      hasSponsorships,
    },
  });
}

export const dynamic = 'force-dynamic';
