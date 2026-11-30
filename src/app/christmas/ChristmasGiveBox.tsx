'use client';

import { useEffect, useState } from 'react';
import { christmasProgress } from '@/lib/christmas';

/**
 * The giving part of the Christmas classroom ask: progress in kids'
 * shares, the amount buttons, an "other amount" box and the
 * designation line. Used inside the kid-page card and on /christmas,
 * so both start the same checkout.
 *
 * The bar counts kids' shares (raised / $30) against the number of
 * kids, which reads as people joining in even while the dollar total
 * is small. The dollar figures sit underneath. Past the goal the
 * classroom bar turns green and stays, and a second bar counts kids
 * getting shoes and clothes ($30 each); the button labels follow.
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

  const { shares, kidsDressed, phase, shoesGoal } = christmasProgress(raised);
  const classroomPct =
    goal > 0 ? Math.min(100, Math.max(raised > 0 ? 2 : 0, (raised / goal) * 100)) : 0;
  const shoesRaised = Math.max(0, raised - goal);
  const shoesPct =
    shoesGoal > 0 ? Math.min(100, Math.max(shoesRaised > 0 ? 2 : 0, (shoesRaised / shoesGoal) * 100)) : 0;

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
      {phase === 'classroom' ? (
        <div className="mb-5">
          <p className={`text-base font-bold ${strong} mb-2`}>
            {shares} of {kidCount} kids&rsquo; shares given
          </p>
          <div
            className={`h-2.5 ${track} overflow-hidden`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={goal}
            aria-valuenow={raised}
            aria-label="Raised toward the classroom"
          >
            <div className="h-full bg-[#D4A843]" style={{ width: `${classroomPct}%` }} />
          </div>
          <p className={`text-sm ${soft} mt-2`}>
            ${raised.toLocaleString('en-US')} of ${goal.toLocaleString('en-US')}
          </p>
        </div>
      ) : (
        <div className="mb-5">
          {/* The classroom bar stays, full and green, so the win stays visible. */}
          <p className={`text-sm font-bold ${dark ? 'text-[#8fd19e]' : 'text-[#2f7d46]'} mb-1.5`}>
            &#10003; The classroom is funded
          </p>
          <div className={`h-1.5 ${track} overflow-hidden mb-5`} aria-hidden="true">
            <div className="h-full w-full bg-[#3fa45b]" />
          </div>

          <p className={`text-base font-bold ${strong} mb-2`}>
            {phase === 'done'
              ? `All ${kidCount} kids have new shoes and clothes`
              : `${kidsDressed} of ${kidCount} kids have new shoes and clothes`}
          </p>
          <div
            className={`h-2.5 ${track} overflow-hidden`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={shoesGoal}
            aria-valuenow={Math.min(shoesRaised, shoesGoal)}
            aria-label="Raised toward shoes and clothes"
          >
            <div
              className={`h-full ${phase === 'done' ? 'bg-[#3fa45b]' : 'bg-[#D4A843]'}`}
              style={{ width: `${shoesPct}%` }}
            />
          </div>
          <p className={`text-sm ${soft} mt-2`}>
            ${raised.toLocaleString('en-US')} raised. ${perKidCost} buys one kid a pair of shoes and
            a set of clothes.
          </p>
        </div>
      )}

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
                  : phase === 'classroom'
                    ? kids === 1
                      ? 'One kid’s share'
                      : `${kids} kids’ shares`
                    : phase === 'done'
                      ? 'Shoes and clothes'
                      : kids === 1
                        ? 'Dresses one kid'
                        : `Dresses ${kids} kids`}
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
