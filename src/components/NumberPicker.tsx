'use client';

/**
 * "Pick the number on the back", under a cart line that has the $25 a
 * month. Checks the number with /api/shirts/number-check before it goes
 * on the line; the checkout holds it. See src/lib/custom-numbers.ts.
 */

import { useState } from 'react';
import { CUSTOM_NUMBER_PREMIUM, formatShirtNumber, parseWantedNumber } from '@/lib/custom-numbers';
import { readHeldCheckout } from '@/lib/checkout-hold-client';

export function NumberPicker({
  value,
  onChange,
  takenElsewhere,
}: {
  value: number | undefined;
  onChange: (n: number | null) => void;
  /** Numbers already picked on other lines of this cart. */
  takenElsewhere: number[];
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (value != null) {
    return (
      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className="text-[#0d0d0d]">
          <span className="font-semibold">Your number: {formatShirtNumber(value)}</span>
          <span className="text-[#D4A843] ml-1.5">+${CUSTOM_NUMBER_PREMIUM}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            onChange(null);
            setText('');
            setMessage(null);
          }}
          className="text-[#888] hover:text-[#0d0d0d] underline"
        >
          Change
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 text-xs text-[#888] hover:text-[#0d0d0d] underline text-left"
      >
        Pick the number on the back (+${CUSTOM_NUMBER_PREMIUM})
      </button>
    );
  }

  async function check(e: React.FormEvent) {
    e.preventDefault();
    const n = parseWantedNumber(text);
    if (n == null) {
      setMessage('Type a number, like 318.');
      return;
    }
    if (takenElsewhere.includes(n)) {
      setMessage(`${formatShirtNumber(n)} is already on another piece in your cart.`);
      return;
    }
    setChecking(true);
    setMessage(null);
    try {
      // The buyer's own earlier checkout may be holding this number for them.
      const own = readHeldCheckout()?.sessionId;
      const res = await fetch(`/api/shirts/number-check?n=${n}${own ? `&session=${encodeURIComponent(own)}` : ''}`, { cache: 'no-store' });
      const d = (await res.json()) as { ok?: boolean; message?: string };
      if (d.ok) {
        onChange(n);
        setOpen(false);
      } else {
        setMessage(d.message || 'That number is not open.');
      }
    } catch {
      setMessage('We could not check that number. Try again in a minute.');
    } finally {
      setChecking(false);
    }
  }

  return (
    <form onSubmit={check} className="mt-2 space-y-1.5">
      <div className="flex gap-2">
        <input
          type="text"
          inputMode="numeric"
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="Number"
          autoFocus
          maxLength={6}
          aria-label="The number you want on the back"
          className="w-28 border border-[#e8e0d4] bg-white px-3 py-1.5 text-sm text-[#0d0d0d] focus:outline-none focus:border-[#D4A843]"
        />
        <button
          type="submit"
          disabled={checking}
          className="bg-[#0d0d0d] text-[#FFF8F0] font-bold uppercase tracking-wider text-xs px-3 py-1.5 hover:bg-[#333] transition-colors disabled:opacity-60"
        >
          {checking ? 'Checking' : 'Check'}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setMessage(null);
          }}
          className="text-xs text-[#888] hover:text-[#0d0d0d] underline"
        >
          Cancel
        </button>
      </div>
      {message && <p className="text-xs text-[#555] leading-snug">{message}</p>}
    </form>
  );
}
