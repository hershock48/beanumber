'use client';

import { useEffect, useState } from 'react';
import { christmasProgress } from '@/lib/christmas';

/**
 * The giving part of the Christmas ask: progress in kids with a
 * present, the amount buttons, an "other amount" box and the
 * designation line. Used inside the kid-page card and on /christmas,
 * so both start the same checkout.
 *
 * The bar counts kids covered (raised / $30, a set of clothes and a
 * pair of shoes each) against the number of kids, which reads as
 * people joining in even while the dollar total is small. The dollar
 * figures sit underneath. Once every kid is covered the bar turns
 * green and the button labels say the rest goes where it's needed.
 */
export function ChristmasGiveBox({
  shirtNumber,
  firstName,
  amounts,
  perKidCost,
  kidCount,
  raised,
  goal,
  customMin,
  customMax,
  designation,
  tone = 'dark',
}: {
  shirtNumber?: number;
  firstName?: string;
  amounts: readonly number[];
  perKidCost: number;
  kidCount: number;
  raised: number;
  goal: number;
  customMin: number;
  customMax: number;
  designation: string;
  /** 'dark' inside the kid-page card, 'light' on the /christmas page. */
  tone?: 'dark' | 'light';
}) {
  const [busy, setBusy] = useState<number | 'other' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [otherOpen, setOtherOpen] = useState(false);
  const [other, setOther] = useState('');
  const hasKid = Boolean(shirtNumber && firstName);

  const { kidsCovered, phase } = christmasProgress(raised);
  const pct = goal > 0 ? Math.min(100, Math.max(raised > 0 ? 2 : 0, (raised / goal) * 100)) : 0;

  // Coming back from Stripe via the browser's back button restores
  // this component from bfcache with the buttons still disabled.
  useEffect(() => {
    const reset = () => setBusy(null);
    const onVisible = () => {
      if (document.visibilityState === 'visible') reset();
    };
    window.addEventListener('focus', reset);
    window.addEventListener('pageshow', reset);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', reset);
      window.removeEventListener('pageshow', reset);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  async function give(amount: number, which: number | 'other') {
    setBusy(which);
    setError(null);
    try {
      const res = await fetch('/api/create-christmas-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          hasKid ? { amount, shirtNumber, childFirstName: firstName } : { amount }
        ),
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || 'Could not start checkout.');
      window.location.href = data.url;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      setBusy(null);
    }
  }

  function giveOther() {
    const n = Number(other.replace(/[$,\s]/g, ''));
    if (!Number.isInteger(n) || n < customMin || n > customMax) {
      setError(`Enter a whole-dollar amount from $${customMin} to $${customMax.toLocaleString('en-US')}.`);
      return;
    }
    void give(n, 'other');
  }

  const dark = tone === 'dark';
  const strong = dark ? 'text-white' : 'text-[#0d0d0d]';
  const soft = dark ? 'text-[#d8cfc1]' : 'text-[#555]';
  const track = dark ? 'bg-[#3a2e1f]' : 'bg-[#efe6d8]';
  const button = dark
    ? 'bg-white hover:bg-[#f5f0e8] text-[#1a1208]'
    : 'bg-[#1a1208] hover:bg-[#2c2114] text-white';
  const buttonSub = dark ? 'text-[#6b5d4a]' : 'text-[#c9bca7]';

  return (
    <div>
      <div className="mb-5">
        <p
          className={`text-base font-bold mb-2 ${
            phase === 'done' ? (dark ? 'text-[#8fd19e]' : 'text-[#2f7d46]') : strong
          }`}
        >
          {phase === 'done'
            ? `✓ All ${kidCount} kids have a Christmas present`
            : `${kidsCovered} of ${kidCount} kids have a Christmas present`}
        </p>
        <div
          className={`h-2.5 ${track} overflow-hidden`}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={goal}
          aria-valuenow={Math.min(raised, goal)}
          aria-label="Raised toward the kids’ clothes and shoes"
        >
          <div
            className={`h-full ${phase === 'done' ? 'bg-[#3fa45b]' : 'bg-[#D4A843]'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className={`text-sm ${soft} mt-2`}>
          {phase === 'done'
            ? `$${raised.toLocaleString('en-US')} raised. Anything more goes where the campus needs it most.`
            : `$${raised.toLocaleString('en-US')} of $${goal.toLocaleString('en-US')}`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-3">
        {amounts.map(amount => {
          const kids = Math.max(1, Math.floor(amount / perKidCost));
          return (
            <button
              key={amount}
              type="button"
              onClick={() => give(amount, amount)}
              disabled={busy !== null}
              className={`${button} disabled:opacity-60 px-4 py-3 transition-colors text-left`}
            >
              <span className="block text-lg font-bold">${amount}</span>
              <span className={`block text-xs uppercase tracking-wider ${buttonSub}`}>
                {busy === amount
                  ? 'One moment'
                  : phase === 'done'
                    ? 'Where it’s needed most'
                    : kids === 1
                      ? 'One kid’s present'
                      : `${kids} kids’ presents`}
              </span>
            </button>
          );
        })}
      </div>

      {otherOpen ? (
        <div className="flex gap-2 mb-4">
          <label className="sr-only" htmlFor="christmas-other-amount">
            Other amount in dollars
          </label>
          <div className={`flex-1 flex items-center ${dark ? 'bg-white' : 'bg-white border border-[#e8e0d4]'} px-3`}>
            <span className="text-[#1a1208] font-bold mr-1">$</span>
            <input
              id="christmas-other-amount"
              inputMode="numeric"
              autoComplete="off"
              value={other}
              onChange={e => setOther(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') giveOther();
              }}
              placeholder="Amount"
              className="w-full py-3 text-[#1a1208] outline-none bg-transparent"
            />
          </div>
          <button
            type="button"
            onClick={giveOther}
            disabled={busy !== null}
            className="bg-[#D4A843] hover:bg-[#c49a3a] disabled:opacity-60 text-[#0d0d0d] font-bold uppercase tracking-wider text-xs px-5"
          >
            {busy === 'other' ? 'One moment' : 'Give'}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOtherOpen(true)}
          className={`text-sm underline underline-offset-4 ${soft} mb-4`}
        >
          Give a different amount
        </button>
      )}

      {error && <p className={`text-sm ${dark ? 'text-[#f3c3b3]' : 'text-[#b23a1e]'} mb-3`}>{error}</p>}

      <p className={`text-sm ${soft} leading-relaxed`}>{designation}</p>
    </div>
  );
}
