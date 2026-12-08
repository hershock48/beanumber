'use client';

/**
 * Live number bits on /shirts.
 *
 *   NextUpPill: "Next shirt out: #0318", refreshed every 30 seconds.
 *     Hidden until the number lock is on (the API returns null).
 *   HeldBanner: when the buyer comes back from Stripe with numbers
 *     still held, a bar with the countdown and a way back to checkout.
 *   RestoreCapture: /shirts?restore=<session id> (the abandoned-checkout
 *     email link) puts that checkout's pieces back in the cart.
 */

import { useEffect, useState } from 'react';
import { useCart } from '@/components/CartContext';
import {
  clearHeldCheckout,
  mmss,
  readHeldCheckout,
  secondsLeft,
  type HeldCheckout,
} from '@/lib/checkout-hold-client';

const label = (n: number) => `#${String(n).padStart(4, '0')}`;

export function NextUpPill() {
  const [nextUp, setNextUp] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch('/api/numbers/next', { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then((d: { nextUp?: number | null } | null) => {
          if (!cancelled) setNextUp(d?.nextUp ?? null);
        })
        .catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  if (nextUp == null) return null;
  return (
    <div className="inline-flex items-center gap-2.5 border border-[#e8e0d4] bg-white px-4 py-2 mb-6" aria-live="polite">
      <span className="relative flex w-2 h-2" aria-hidden>
        <span className="absolute inline-flex w-full h-full rounded-full bg-[#D4A843] opacity-60 animate-ping" />
        <span className="relative inline-flex w-2 h-2 rounded-full bg-[#D4A843]" />
      </span>
      <span className="text-xs uppercase tracking-[0.2em] text-[#777]">Next shirt out</span>
      <span className="font-bold tracking-[0.1em] text-[#0d0d0d]" style={{ fontFamily: '"Courier New", ui-monospace, monospace' }}>
        {label(nextUp)}
      </span>
    </div>
  );
}

export function HeldBanner() {
  const [held, setHeld] = useState<HeldCheckout | null>(null);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    const h = readHeldCheckout();
    if (!h || secondsLeft(h) === 0) {
      if (h) clearHeldCheckout();
      return;
    }
    setHeld(h);
    setLeft(secondsLeft(h));
    const t = setInterval(() => {
      const s = secondsLeft(h);
      setLeft(s);
      if (s === 0) {
        clearHeldCheckout();
        setHeld(null);
        clearInterval(t);
      }
    }, 1000);
    return () => clearInterval(t);
  }, []);

  if (!held || left === 0) return null;
  const nums = held.numbers.map(label).join(', ');
  return (
    <div className="bg-[#0d0d0d] text-white px-5 py-3" role="status">
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
        <span>
          <span className="font-bold" style={{ fontFamily: '"Courier New", ui-monospace, monospace' }}>{nums}</span>{' '}
          {held.numbers.length === 1 ? 'is' : 'are'} held for you
        </span>
        <span className="font-bold tabular-nums text-[#D4A843]">{mmss(left)}</span>
        <a href={held.url} className="font-semibold underline underline-offset-4 hover:text-[#D4A843]">
          Back to checkout
        </a>
      </div>
    </div>
  );
}

export function RestoreCapture() {
  const { addItem, setIsOpen } = useCart();
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('restore');
    if (!id) return;
    let cancelled = false;
    fetch(`/api/shirts/restore?session_id=${encodeURIComponent(id)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then((d: { items?: { shirtId: string; shirtName: string; color: string; size: string; continueMonthly: boolean; price: number }[] }) => {
        if (cancelled || !d.items?.length) return;
        for (const item of d.items) addItem(item);
        setIsOpen(true);
        // Drop the parameter so a refresh does not add the pieces twice.
        const url = new URL(window.location.href);
        url.searchParams.delete('restore');
        window.history.replaceState(null, '', url.toString());
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
