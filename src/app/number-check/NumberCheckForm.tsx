'use client';

import { useState } from 'react';

export function NumberCheckForm({
  token,
  onFile,
}: {
  token: string;
  onFile: Array<{ number: number; firstName: string | null }>;
}) {
  const [numbers, setNumbers] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  // What they can do with each number they reported (lib/number-status).
  const [results, setResults] = useState<
    Array<{ number: number; status: 'yours' | 'free' | 'taken' | 'no_kid' | 'unknown' }>
  >([]);

  const onFileText = onFile
    .map(k => (k.firstName ? `#${k.number} (${k.firstName})` : `#${k.number}`))
    .join(', ');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!numbers.trim()) {
      setError('Type the number on your shirt.');
      setState('error');
      return;
    }
    setState('sending');
    setError('');
    try {
      const res = await fetch('/api/number-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ t: token, numbers, note }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'That didn’t go through. Try again, or email Kevin@beanumber.org.');
        setState('error');
        return;
      }
      setResults(Array.isArray(data?.results) ? data.results : []);
      setState('sent');
    } catch {
      setError('That didn’t go through. Try again, or email Kevin@beanumber.org.');
      setState('error');
    }
  }

  if (state === 'sent') {
    return (
      <div className="bg-white border border-[#e8e0d4] p-6 md:p-8">
        <h1 className="font-serif text-2xl text-[#0d0d0d] mb-3">Thank you.</h1>
        <p className="text-[#555] leading-relaxed">
          Kevin has your answer and will fix our records.
          {results.some(r => r.status === 'free') ? ' You don’t have to wait for him.' : ''}
        </p>
        {results.length > 0 ? (
          <ul className="mt-5 space-y-4">
            {results.map(r => (
              <li key={r.number} className="border-t border-[#e8e0d4] pt-4">
                <p className="font-bold text-[#0d0d0d] mb-1">#{r.number}</p>
                {r.status === 'free' ? (
                  <>
                    <p className="text-[#555] leading-relaxed mb-3">
                      Nobody has claimed #{r.number} yet. Open its page to meet your kid, then tap Claim
                      your Number and type this email. We&rsquo;ll email you a link: tap it and
                      #{r.number} is yours. If we have a different number for you, that email lets you
                      switch.
                    </p>
                    <a
                      href={`/children/${r.number}`}
                      className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-[0.08em] text-sm px-5 py-3"
                    >
                      Claim #{r.number}
                    </a>
                  </>
                ) : r.status === 'yours' ? (
                  <>
                    <p className="text-[#555] leading-relaxed mb-2">#{r.number} is already yours.</p>
                    <a href={`/children/${r.number}`} className="underline font-bold text-[#0d0d0d]">
                      Go to #{r.number}&rsquo;s page
                    </a>
                  </>
                ) : r.status === 'taken' ? (
                  <p className="text-[#555] leading-relaxed">
                    #{r.number} is linked to a different email in our records. Kevin will sort out who
                    has the shirt and email you. Nothing for you to do.
                  </p>
                ) : r.status === 'no_kid' ? (
                  <p className="text-[#555] leading-relaxed">
                    #{r.number} isn&rsquo;t connected to a kid yet. Kevin will connect it and email you.
                  </p>
                ) : (
                  <p className="text-[#555] leading-relaxed">
                    We couldn&rsquo;t check #{r.number} just now. Kevin will check it and email you.
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {results.filter(r => r.status === 'free').length > 1 ? (
          <p className="text-sm text-[#777] leading-relaxed mt-5 border-t border-[#e8e0d4] pt-4">
            Claim them one at a time, and tap the link we email you after each one.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="bg-white border border-[#e8e0d4] p-6 md:p-8">
      <h1 className="font-serif text-2xl text-[#0d0d0d] mb-3">What number is on your shirt?</h1>
      <p className="text-[#555] leading-relaxed mb-6">
        {onFile.length
          ? `We have you down for ${onFileText}. We moved to a new system this year, so tell us the number on the back of your shirt and we’ll fix it.`
          : 'We moved to a new system this year and don’t have your shirt’s number in our records. Tell us the number on the back of your shirt and we’ll connect you to your kid’s page.'}
      </p>

      <label htmlFor="nc-numbers" className="block text-sm font-bold text-[#0d0d0d] mb-1">
        Number on your shirt
      </label>
      <p className="text-xs text-[#777] mb-2">Have more than one shirt? List every number.</p>
      <input
        id="nc-numbers"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={120}
        value={numbers}
        onChange={e => setNumbers(e.target.value)}
        className="w-full border border-[#e8e0d4] px-3 py-3 text-lg mb-5 focus:outline-none focus:border-[#D4A843]"
        placeholder="e.g. 34"
      />

      <label htmlFor="nc-note" className="block text-sm font-bold text-[#0d0d0d] mb-1">
        Anything else? <span className="font-normal text-[#777]">(optional)</span>
      </label>
      <textarea
        id="nc-note"
        maxLength={1000}
        rows={3}
        value={note}
        onChange={e => setNote(e.target.value)}
        className="w-full border border-[#e8e0d4] px-3 py-2 mb-5 focus:outline-none focus:border-[#D4A843]"
        placeholder="e.g. one shirt is my daughter’s"
      />

      {state === 'error' && error ? (
        <p role="alert" className="text-sm text-[#9b2c2c] mb-4">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={state === 'sending'}
        className="w-full bg-[#0d0d0d] text-white font-bold uppercase tracking-[0.08em] text-sm py-4 disabled:opacity-60"
      >
        {state === 'sending' ? 'Sending…' : 'Send to Kevin'}
      </button>
    </form>
  );
}
