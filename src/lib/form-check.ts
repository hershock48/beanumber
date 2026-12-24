/**
 * Bot check for the sign-in form. People never see it.
 *
 * Why: on 2026-12-23 a bot typed nine strangers' emails and low shirt
 * numbers into /signin in one day. Each one either mailed a stranger a
 * claim link or told Kevin a number needed him. Every submit now has to
 * carry four things a person's browser produces without trying:
 *
 *   token   signed by the server when it drew the page, so a script
 *           posting straight to the API has nothing to send
 *   age     at least MIN_AGE_MS between drawing the page and the submit
 *   trap    a field people can't see or tab to, still empty
 *   acts    at least one real key press, tap, click or paste
 *
 * A refusal is never silent. The page says so and gives Kevin's
 * address, because a wrong guess here locks out someone holding a shirt.
 */
import crypto from 'crypto';

export const MIN_AGE_MS = 2000;
export const MAX_AGE_MS = 48 * 60 * 60 * 1000;

export type FormCheckResult =
  | { ok: true; ageMs: number | null }
  | { ok: false; reason: 'no_token' | 'bad_token' | 'expired' | 'too_fast' | 'trap' | 'webdriver' | 'no_input' };

export interface FormEvidence {
  token?: string | null;
  trap?: string | null;
  acts?: number | null;
  webdriver?: boolean | null;
}

function sign(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(`form-check:${payload}`).digest('base64url');
}

/** Drawn into the page. Null when there is no secret to sign with. */
export function makeFormToken(now: number = Date.now(), secret = process.env.CRON_SECRET): string | null {
  if (!secret) return null;
  const payload = now.toString(36);
  return `${payload}.${sign(payload, secret)}`;
}

export function checkForm(
  e: FormEvidence | null | undefined,
  now: number = Date.now(),
  secret = process.env.CRON_SECRET
): FormCheckResult {
  let ageMs: number | null = null;
  // No secret means no page could have carried a token. Sign-in links
  // can't be signed then either, so there is nothing here to protect.
  if (secret) {
    if (!e?.token) return { ok: false, reason: 'no_token' };
    const [payload, sig] = e.token.split('.');
    const want = Buffer.from(sign(payload || '', secret));
    const got = Buffer.from(sig || '');
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) {
      return { ok: false, reason: 'bad_token' };
    }
    ageMs = now - parseInt(payload, 36);
    if (ageMs > MAX_AGE_MS) return { ok: false, reason: 'expired' };
    if (ageMs < MIN_AGE_MS) return { ok: false, reason: 'too_fast' };
  }
  if (e?.trap) return { ok: false, reason: 'trap' };
  if (e?.webdriver) return { ok: false, reason: 'webdriver' };
  if (!e?.acts || e.acts < 1) return { ok: false, reason: 'no_input' };
  return { ok: true, ageMs };
}
