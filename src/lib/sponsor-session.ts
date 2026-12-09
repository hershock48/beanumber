/**
 * Sponsor session cookie: the one place that writes and reads
 * `sponsor_session`.
 *
 * Until 2026-12-03 the cookie was plain JSON `{ email, sponsorCode,
 * expires }` and nothing checked where it came from. Anyone could set
 * it in their browser's dev tools with a sponsor's email and be that
 * sponsor: read the kid's letters and personal updates, write notes,
 * open /me, upload files. Now the value is signed on the server and
 * every reader verifies the signature before trusting a field.
 *
 * Format: `v1.<base64url(JSON payload)>.<base64url(HMAC-SHA256)>`
 * Payload: `{ m: emailLower, c: sponsorCode, x: expirySeconds }`
 *
 * Old unsigned JSON cookies are refused outright. There is no grace
 * window: a forged unsigned cookie looks byte-for-byte like a real
 * old one, so accepting old cookies for any length of time keeps the
 * hole open for that long. Sponsors holding an old cookie look
 * signed out on their next visit and sign in again by magic link.
 *
 * Signing secret: SPONSOR_SESSION_SECRET when set, otherwise
 * CRON_SECRET (the same secret the magic-link tokens use). The HMAC
 * input is prefixed with a purpose label, so a signature made for a
 * recovery or claim-confirm token can never pass as a session, and
 * the other way round, even though they share a secret.
 *
 * Rotating the secret signs every sponsor out on their next request.
 * That is the panic button if a secret ever leaks.
 */
import crypto from 'crypto';
import { cookies } from 'next/headers';
import { SESSION } from './constants';

const VERSION = 'v1';
const PURPOSE = 'ban-sponsor-session-v1';

export interface SponsorSession {
  /** Lowercased, trimmed. */
  email: string;
  sponsorCode: string;
  expires: Date;
}

function getSecret(): string {
  const secret = process.env.SPONSOR_SESSION_SECRET || process.env.CRON_SECRET;
  if (!secret) {
    throw new Error(
      'SPONSOR_SESSION_SECRET (or CRON_SECRET) is required to sign sponsor sessions.'
    );
  }
  return secret;
}

function sign(b64Payload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${PURPOSE}.${b64Payload}`)
    .digest('base64url');
}

/**
 * Build a signed cookie value. Pure apart from reading the secret;
 * `now` is injectable for tests.
 */
export function mintSponsorSessionValue(
  email: string,
  sponsorCode: string,
  opts: { now?: Date; maxAgeSeconds?: number } = {}
): { value: string; expires: Date } {
  const m = (email || '').trim().toLowerCase();
  if (!m) throw new Error('mintSponsorSessionValue: email is required.');
  const nowMs = (opts.now ?? new Date()).getTime();
  const maxAge = opts.maxAgeSeconds ?? SESSION.MAX_AGE_SECONDS;
  const x = Math.floor(nowMs / 1000) + maxAge;
  const payload = JSON.stringify({ m, c: sponsorCode || '', x });
  const b64Payload = Buffer.from(payload).toString('base64url');
  const sig = sign(b64Payload, getSecret());
  return { value: `${VERSION}.${b64Payload}.${sig}`, expires: new Date(x * 1000) };
}

/**
 * Verify a cookie value. Returns null for anything that is not a
 * well-formed, correctly signed, unexpired v1 session, including
 * every old unsigned JSON cookie.
 */
export function verifySponsorSessionValue(
  value: string | null | undefined,
  opts: { now?: Date } = {}
): SponsorSession | null {
  if (!value) return null;
  const parts = value.split('.');
  if (parts.length !== 3 || parts[0] !== VERSION) return null;
  const [, b64Payload, sig] = parts;

  let expected: string;
  try {
    expected = sign(b64Payload, getSecret());
  } catch {
    return null;
  }
  // timingSafeEqual throws on unequal lengths, so check length first.
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(b64Payload, 'base64url').toString());
    if (typeof payload?.m !== 'string' || !payload.m) return null;
    if (typeof payload?.c !== 'string') return null;
    if (typeof payload?.x !== 'number' || !Number.isFinite(payload.x)) return null;
    const nowSec = Math.floor((opts.now ?? new Date()).getTime() / 1000);
    if (payload.x <= nowSec) return null;
    return {
      email: payload.m.trim().toLowerCase(),
      sponsorCode: payload.c,
      expires: new Date(payload.x * 1000),
    };
  } catch {
    return null;
  }
}

// ─── Next.js cookie wrappers ────────────────────────────────────

/** The verified session for this request, or null. */
export async function readSponsorSession(): Promise<SponsorSession | null> {
  try {
    const cookieStore = await cookies();
    return verifySponsorSessionValue(cookieStore.get(SESSION.COOKIE_NAME)?.value);
  } catch {
    return null;
  }
}

/** Signed-in email (lowercased), or null. */
export async function getViewerEmail(): Promise<string | null> {
  return (await readSponsorSession())?.email ?? null;
}

/** Sponsor code the session was minted with, or null. */
export async function getViewerSponsorCode(): Promise<string | null> {
  return (await readSponsorSession())?.sponsorCode || null;
}

/**
 * Sign the viewer in. Only call from a Route Handler or Server Action
 * (Server Components cannot set cookies), and only after the caller
 * has proved who they are: magic-link token, or a matching Stripe
 * checkout session.
 */
export async function setSponsorSessionCookie(
  email: string,
  sponsorCode: string,
  /** Shorter than the usual year, for a sign-in with weaker proof. */
  maxAgeSeconds?: number
): Promise<void> {
  const { value, expires } = mintSponsorSessionValue(
    email,
    sponsorCode,
    maxAgeSeconds ? { maxAgeSeconds } : {}
  );
  const cookieStore = await cookies();
  cookieStore.set(SESSION.COOKIE_NAME, value, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    expires,
    path: SESSION.PATH,
  });
}
