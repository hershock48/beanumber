/**
 * Edge-runtime admin session verifier.
 *
 * The Next.js middleware runs on the Edge runtime, where Node's
 * `crypto` module is unavailable. This file does the same HMAC-SHA256
 * cookie verification as `admin-session.ts`, but using Web Crypto so
 * it runs cleanly on Edge.
 *
 * Same cookie format as `admin-session.ts`:
 *   base64url(JSON payload) + '.' + hex HMAC-SHA256(payload, secret)
 *
 * Both implementations interpret the same cookie value identically.
 * Server (Node) code keeps using `admin-session.ts` for the sync API;
 * middleware uses this module.
 */

export const ADMIN_SESSION_COOKIE = 'ban_admin_session';

function getSecret(): string | null {
  const secret =
    process.env.ADMIN_SESSION_SECRET ||
    process.env.ADMIN_PASSWORD ||
    process.env.CRON_SECRET ||
    '';
  return secret || null;
}

function fromBase64Url(s: string): string {
  let b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return atob(b64);
}

function bytesToHex(buf: ArrayBuffer): string {
  const view = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < view.length; i++) {
    out += view[i].toString(16).padStart(2, '0');
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verify a session cookie value on the Edge and say whose it is. Null
 * unless the signature is valid AND the payload's exp is in the
 * future. A cookie with no role is Kevin's, as in `getAdminRole()`.
 */
export async function readSessionRoleEdge(
  value: string | undefined
): Promise<'admin' | 'simon' | null> {
  if (!value) return null;
  const dot = value.lastIndexOf('.');
  if (dot < 0) return null;

  const b64 = value.slice(0, dot);
  const sig = value.slice(dot + 1);

  const secret = getSecret();
  if (!secret) return null;

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const expectedBytes = await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(b64)
    );
    const expected = bytesToHex(expectedBytes);
    if (!constantTimeEqual(expected, sig)) return null;

    const json = fromBase64Url(b64);
    const payload = JSON.parse(json) as { exp?: number; role?: string };
    if (typeof payload.exp !== 'number') return null;
    if (payload.exp < Date.now()) return null;
    return payload.role === 'simon' ? 'simon' : 'admin';
  } catch {
    return null;
  }
}
