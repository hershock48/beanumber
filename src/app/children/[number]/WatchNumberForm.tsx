'use client';

/**
 * "Tell me when we get there" on the locked page of a number the
 * shirts have not reached. Posts to /api/numbers/watch.
 */

import { useState } from 'react';

export function WatchNumberForm({ shirtNumber, label }: { shirtNumber: number; label: string }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setState('sending');
    try {
      const res = await fetch('/api/numbers/watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, number: shirtNumber }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
      setState('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
      setState('idle');
    }
  }

  if (state === 'done') {
    return (
      <p className="text-[#0d0d0d] font-semibold">
        You&rsquo;re on the list. We&rsquo;ll email you when the shirts reach {label}.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col sm:flex-row gap-2 max-w-md mx-auto">
      <label htmlFor="watch-email" className="sr-only">Email</label>
      <input
        id="watch-email"
        type="email"
        required
        autoComplete="email"
        value={email}
        onChange={e => setEmail(e.target.value)}
        placeholder="you@email.com"
        className="flex-1 border border-[#e8e0d4] bg-white px-4 py-3 text-[#0d0d0d] focus:outline-none focus:border-[#D4A843]"
      />
      <button
        type="submit"
        disabled={state === 'sending'}
        className="bg-[#0d0d0d] text-white font-bold uppercase tracking-wider text-sm px-6 py-3 hover:bg-[#333] transition-colors disabled:opacity-60 cursor-pointer"
      >
        {state === 'sending' ? 'Saving' : 'Tell me'}
      </button>
      {error && <p className="text-sm text-red-600 sm:basis-full">{error}</p>}
    </form>
  );
}
