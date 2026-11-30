'use client';

import { useEffect, useState } from 'react';

/**
 * Christmas at the campus: the seasonal card on /[N] and on /christmas.
 *
 * One fund, one shared gift: the new classroom block at Hope Bridge
 * (see src/lib/christmas.ts for why it changed from school bags on
 * 2026-11-30). On a kid page the card names the kid's school; on
 * /christmas there is no kid, so it speaks to the whole campus. The
 * progress bar is the fund total from christmasRaised(), passed in by
 * the server.
 *
 * Shown to everyone who can see the page (sponsor, holder, cold
 * visitor). Hidden on departed kids' pages and once the campaign
 * closes; the server decides both and leaves this out of the tree.
 */
export function ChristmasGiftCard({
  shirtNumber,
  firstName,
  year,
  amounts,
  perKidCost,
  raised,
  goal,
  closesOnLabel,
  designation,
}: {
  /** Omit both on /christmas, where there is no kid in view. */
  shirtNumber?: number;
  firstName?: string;
  year: number;
  amounts: readonly number[];
  perKidCost: number;
  raised: number;
  goal: number;
  closesOnLabel: string;
  designation: string;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasKid = Boolean(shirtNumber && firstName);
  const pct = goal > 0 ? Math.min(100, Math.round((raised / goal) * 100)) : 0;

  // Coming back from Stripe via the browser's back button restores
  // this component from bfcache with the button still disabled.
  // Same fix DonationSection uses: clear on focus/visibility.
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

  async function give(amount: number) {
    setBusy(amount);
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

  return (
    <section className="bg-[#1a1208] text-white p-7 md:p-8">
      <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-3">
        Christmas {year}
      </p>
      <h2
        className="text-2xl md:text-[28px] mb-3 leading-tight"
        style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
      >
        {hasKid
          ? `This Christmas we're building ${firstName}'s school a new classroom.`
          : "This Christmas we're building Hope Bridge a new classroom."}
      </h2>
      <p className="text-[#d8cfc1] text-sm md:text-base leading-relaxed mb-2">
        For some of the kids who graduated top class in November, that was their last day of
        school. There&rsquo;s no room for them to keep going next year. Simon told us the best
        gift for the kids this year is a new classroom block, so that&rsquo;s where every
        Christmas gift goes.
      </p>
      <p className="text-[#d8cfc1] text-sm md:text-base leading-relaxed mb-5">
        ${perKidCost} is one kid&rsquo;s share. We&rsquo;re on the campus over New Year and the
        photos of the site go up on every kid&rsquo;s page. Gifts close {closesOnLabel}.
      </p>

      <div className="mb-5">
        <div className="flex items-baseline justify-between text-sm mb-2">
          <span className="font-bold text-white">${raised.toLocaleString('en-US')} raised</span>
          <span className="text-[#a89a85]">of ${goal.toLocaleString('en-US')}</span>
        </div>
        <div
          className="h-2 bg-[#3a2e1f] overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={goal}
          aria-valuenow={raised}
          aria-label="Raised toward the classroom"
        >
          <div className="h-full bg-[#D4A843]" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        {amounts.map(amount => {
          const kids = Math.max(1, Math.floor(amount / perKidCost));
          return (
            <button
              key={amount}
              type="button"
              onClick={() => give(amount)}
              disabled={busy !== null}
              className="flex-1 bg-white hover:bg-[#f5f0e8] disabled:opacity-60 text-[#1a1208] px-5 py-3 transition-colors text-left"
            >
              <span className="block text-lg font-bold">${amount}</span>
              <span className="block text-xs uppercase tracking-wider text-[#6b5d4a]">
                {busy === amount ? 'One moment' : kids === 1 ? "One kid's share" : `${kids} kids' shares`}
              </span>
            </button>
          );
        })}
      </div>

      {error && <p className="text-sm text-[#f3c3b3] mb-3">{error}</p>}

      <p className="text-xs text-[#a89a85] leading-relaxed">{designation}</p>
    </section>
  );
}
