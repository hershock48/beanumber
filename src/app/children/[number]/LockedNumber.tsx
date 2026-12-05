/**
 * The page a number shows before it is out in the world
 * (src/lib/number-lock.ts). No kid data reaches this page: the frosted
 * card behind the number is drawn, never a blurred photo, so nothing
 * can be un-blurred from the page source.
 */

import Link from 'next/link';
import { BANNavigation } from '@/components/BANNavigation';
import { BANFooter } from '@/components/BANFooter';
import { shirtNumberLabel, type NumberLock } from '@/lib/number-lock';
import { WatchNumberForm } from './WatchNumberForm';

type Locked = Exclude<NumberLock, { state: 'open' }>;

function FrostedNumber({ label }: { label: string }) {
  return (
    <div className="relative mx-auto w-full max-w-sm aspect-[4/5] overflow-hidden border border-[#e8e0d4] bg-[#f3ebdd]">
      {/* Soft shapes under frosted glass, standing in for the photo. */}
      <div aria-hidden className="absolute inset-0">
        <div className="absolute -top-10 left-6 w-56 h-56 rounded-full bg-[#D4A843]/40" />
        <div className="absolute top-24 right-0 w-48 h-64 rounded-full bg-[#8a5a3c]/30" />
        <div className="absolute bottom-0 left-10 w-64 h-40 rounded-full bg-[#5f7a4a]/25" />
      </div>
      <div aria-hidden className="absolute inset-0 backdrop-blur-2xl bg-white/30" />
      <div className="relative h-full flex flex-col items-center justify-center text-center px-6">
        <svg aria-hidden viewBox="0 0 24 24" className="w-7 h-7 text-[#0d0d0d]/60 mb-5" fill="none" stroke="currentColor" strokeWidth={1.6}>
          <rect x="5" y="11" width="14" height="10" rx="1.5" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" strokeLinecap="round" />
        </svg>
        <p className="text-[11px] uppercase tracking-[0.3em] text-[#0d0d0d]/55 mb-2">Order #</p>
        <p
          className="text-5xl md:text-6xl font-bold tracking-[0.12em] text-[#0d0d0d]"
          style={{ fontFamily: '"Courier New", ui-monospace, monospace' }}
        >
          {label.slice(1)}
        </p>
        <div className="w-12 h-px bg-[#D4A843] mt-6" />
      </div>
    </div>
  );
}

export function LockedNumber({ lock }: { lock: Locked }) {
  const label = shirtNumberLabel(lock.n);
  const nextLabel = lock.state === 'printing' ? null : shirtNumberLabel(lock.nextUp);
  const serif = { fontFamily: 'var(--font-lora), serif', fontWeight: 600 } as const;

  let title: string;
  let body: string;
  if (lock.state === 'printing') {
    title = `${label} is being printed right now.`;
    body = 'It is on its way to the person who ordered it. The kid behind it opens up here when the shirt ships.';
  } else if (lock.state === 'next' && lock.n < lock.nextUp) {
    title = `${label} is about to go out.`;
    body = 'Someone is checking out with it right now. The kid behind it opens up here once it ships on their shirt.';
  } else if (lock.state === 'next') {
    title = `${label} hasn't been printed yet.`;
    body = 'It goes on the next shirt. Whoever wears it meets the kid behind it.';
  } else {
    title = `We're at ${nextLabel}.`;
    body = `${label} is ${lock.distance === 1 ? 'one shirt' : `about ${lock.distance} shirts`} away. The kid behind it is already at the campus, waiting for someone to wear their number.`;
  }

  return (
    <div className="min-h-screen bg-[#FFF8F0]">
      <BANNavigation currentPath={'/children/' + lock.n} />

      <main className="max-w-3xl mx-auto px-5 py-14 md:py-20">
        <FrostedNumber label={label} />

        <div className="text-center mt-10">
          <h1 className="text-3xl md:text-5xl text-[#0d0d0d] mb-4" style={serif}>
            {title}
          </h1>
          <p className="text-lg text-[#666] leading-relaxed max-w-xl mx-auto mb-8">{body}</p>

          {lock.state !== 'printing' && (
            <Link
              href="/shirts"
              className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-8 hover:bg-[#c49a3a] transition-colors"
            >
              Get the next shirt{nextLabel && lock.state === 'ahead' ? ` (${nextLabel})` : ''}
            </Link>
          )}
        </div>

        {lock.state === 'ahead' && (
          <div className="mt-14 bg-white border border-[#e8e0d4] p-8 md:p-10 text-center">
            <h2 className="text-2xl text-[#0d0d0d] mb-3" style={serif}>
              Want {label} sooner?
            </h2>
            <p className="text-[#666] leading-relaxed max-w-lg mx-auto mb-6">
              Soon you&rsquo;ll be able to claim a number early, before the shirts get there, with a monthly
              sponsorship. Leave your email and we&rsquo;ll tell you when that opens, and again when the shirts reach {label}.
            </p>
            <WatchNumberForm shirtNumber={lock.n} label={label} />
          </div>
        )}

        {lock.state === 'next' && lock.n === lock.nextUp && (
          <div className="mt-14 bg-white border border-[#e8e0d4] p-8 md:p-10 text-center">
            <h2 className="text-2xl text-[#0d0d0d] mb-3" style={serif}>
              Not ready to order?
            </h2>
            <p className="text-[#666] leading-relaxed max-w-lg mx-auto mb-6">
              Leave your email and we&rsquo;ll tell you if {label} is still up for grabs or when it goes out.
            </p>
            <WatchNumberForm shirtNumber={lock.n} label={label} />
          </div>
        )}

        <p className="text-center text-sm text-[#999] mt-12">
          Have this shirt in your hands? Write to{' '}
          <a href="mailto:Kevin@beanumber.org" className="text-[#D4A843] hover:underline">Kevin@beanumber.org</a>
          {' '}and we&rsquo;ll open it for you.
        </p>
      </main>

      <BANFooter />
    </div>
  );
}
