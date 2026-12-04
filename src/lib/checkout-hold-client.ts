/**
 * The browser's note of the checkout it opened and the numbers held
 * for it, kept in sessionStorage so /shirts can show the countdown
 * when the buyer comes back from Stripe, and so the next checkout can
 * hand the same numbers straight back (previous_session_id).
 */

export interface HeldCheckout {
  sessionId: string;
  url: string;
  numbers: number[];
  /** ISO time the Stripe page closes. */
  expiresAt: string;
}

const KEY = 'ban_checkout_hold';

export function readHeldCheckout(): HeldCheckout | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const h = JSON.parse(raw) as HeldCheckout;
    if (!h?.sessionId || !h.url || !Array.isArray(h.numbers) || !h.expiresAt) return null;
    return h;
  } catch {
    return null;
  }
}

export function saveHeldCheckout(h: HeldCheckout): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(h));
  } catch {
    // private-mode storage can throw; the hold still works server-side
  }
}

export function clearHeldCheckout(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

/** Seconds left on the hold, never below 0. */
export function secondsLeft(h: HeldCheckout, now = Date.now()): number {
  return Math.max(0, Math.floor((new Date(h.expiresAt).getTime() - now) / 1000));
}

/** "29:41" */
export function mmss(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
