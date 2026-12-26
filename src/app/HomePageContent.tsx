'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { BANNavigationClient as BANNavigation } from '@/components/BANNavigationClient';
import { BANFooter } from '@/components/BANFooter';
import { Logo } from '@/components/Logo';
import { ArriveBy } from '@/components/ArriveBy';
import { ChristmasStrip } from '@/components/ChristmasStrip';
import { track } from '@/lib/track';
import { numberLabel, useNextUp } from '@/components/useNextUp';
import { homeTiles } from '@/lib/home-tiles';
import { SPONSOR_QUOTE } from '@/lib/home-proof';
import {
  gradeLabelForSponsor,
  isGradeCode,
  type GradeCode,
} from '@/lib/grades';

// ---------------------------------------------------------------------------
// Animated count-up hook — starts as soon as the component mounts on the
// client. The previous version was gated on an IntersectionObserver
// threshold, which left the stats permanently at 0 for users whose
// initial viewport happened to put the stats just below the trigger
// line. The animation is short enough that running unconditionally
// on mount is fine; if the user scrolls down later the numbers are
// already at their final value.
//
// SSR fix (2026-07-16 conversion audit): initial state is `end`, not
// 0 — the server HTML used to read "0 Students · 0 Patients Served",
// which is the trust section saying the opposite of the truth to
// search engines, no-JS visitors, and anyone on a slow connection.
// Now the real numbers are in the HTML from the first byte; on
// hydration the effect resets to 0 and plays the same count-up. The
// initial client render matches the server render (both `end`), so
// there's no hydration mismatch — the animation is purely a
// post-hydration enhancement, exactly what it should have been.
// ---------------------------------------------------------------------------
function useCountUp(end: number, duration = 1800) {
  const [count, setCount] = useState(end);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Respect reduced-motion: keep the real number, skip the replay.
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      // ease-out quad
      const eased = 1 - (1 - progress) * (1 - progress);
      setCount(Math.round(eased * end));
      if (progress < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [end, duration]);

  return { count };
}

/** A kid as the home page draws them. No number: see src/app/page.tsx. */
interface Child {
  id: string;
  first_name: string;
  display_name?: string;
  age?: number;
  grade_class?: string;
  photo_url?: string;
  fun_fact?: string;
}

/** A link into the shop that counts which button was tapped (src/lib/track.ts). */
function ShopLink({
  spot,
  href = '/shirts',
  className,
  children,
  ...rest
}: {
  spot: string;
  href?: string;
  className?: string;
  children: React.ReactNode;
  'aria-label'?: string;
}) {
  return (
    <Link href={href} className={className} onClick={() => track('home_shop_click', { spot })} {...rest}>
      {children}
    </Link>
  );
}

/** What the $25 a month brings. The same four things the shop and the kid page name. */
const STAY_BRINGS = [
  { title: 'Their handwriting', line: 'Write to your Kid from this site and see their handwritten replies.' },
  { title: 'Photos', line: 'Photos of your Kid through the year.' },
  { title: 'The report card', line: 'Their report card at the end of the school year.' },
  { title: 'News from campus', line: 'The campus newsletter, every month.' },
];

function HomePageInner({ initialChildren, nextNumber }: { initialChildren: Child[]; nextNumber: number | null }) {
  const nextUp = useNextUp(nextNumber);
  const [searchNumber, setSearchNumber] = useState('');
  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Roster arrives from the server component (already shuffled, once
  // per ISR regeneration) so the carousel is in the initial HTML —
  // faces for the first paint, content for search engines, no
  // spinner, no pop-in. Replaces the old client fetch of
  // /api/children.
  const childrenWithPhotos = initialChildren.filter(c => !!c.photo_url);

  // Featured kid — the singularity effect, applied (2026-07-16
  // conversion audit). The research is unambiguous: people give more
  // to ONE named child than to a crowd — donors literally gave less
  // to help two children than one (Slovic), and a wall of fifty is
  // statistics wearing name tags. So the section leads with a single
  // kid at full emotional weight, and the carousel demotes to
  // proof-of-realness below. Selection: first kid in the (hourly
  // server-shuffled) roster with a substantive story line, so the
  // featured face rotates with each ISR regeneration. Falls back to
  // any kid with a photo; the block hides if the roster is empty.
  // Deliberately passive like the carousel cards — no link into the
  // kid's bio. The funnel is shirt → reveal → kid, never pick-a-kid.
  const featuredKid =
    childrenWithPhotos.find(c => (c.fun_fact?.trim().length ?? 0) >= 60) ??
    childrenWithPhotos[0] ??
    null;
  const carouselKids = featuredKid
    ? childrenWithPhotos.filter(c => c.id !== featuredKid.id)
    : childrenWithPhotos;

  // Welcome state: user just signed in via magic link and an OLDER
  // email link redirected them to /?welcome=1&n=N (new links deep-
  // link straight to the kid page; this handles the 24h tail of
  // already-sent emails plus any future flow that wants the ritual).
  // We prefill the Number input, focus it, show a "Welcome back"
  // treatment, and forward just_signed_in=1 when they submit.
  //
  // Read from window.location in an effect instead of
  // useSearchParams(): in Next 16 that hook forces a CSR bailout to
  // the nearest Suspense boundary during SSR, and with a null
  // fallback THE ENTIRE HOMEPAGE shipped as blank HTML until the JS
  // bundle loaded — the worst possible first paint for the buyer
  // typing beanumber.org off the shirt insert. The welcome chip is
  // per-visitor personalization; rendering it a frame after hydration
  // is correct, and it keeps the hero + number input in the server
  // HTML.
  const [welcomeFlow, setWelcomeFlow] = useState(false);

  // One visit, counted (2026-12-08). Until now nothing told us how many
  // people open this page or which button sends them to the shop.
  useEffect(() => {
    track('home_view');
  }, []);

  const tiles = homeTiles();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('welcome') !== '1') return;
    setWelcomeFlow(true);
    const n = params.get('n') || '';
    if (/^\d+$/.test(n)) setSearchNumber(n);
    // Deliberately NO auto-focus. Focusing the input made the browser
    // scroll it into view on load — the page "slid down" to the number
    // bar instead of opening at the top (Kevin, 2026-07-17). The
    // welcome chip + prefilled Number communicate everything focus
    // did; anyone entering a number can tap the input themselves.
  }, []);

  // Ref + helper for the children carousel. Kids without profile photos are
  // filtered out — a face is the whole point of the section — and the
  // remaining cards live in a horizontally-snapping scroll container with
  // arrow controls on md+ screens (mobile users swipe natively).
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const scrollCarousel = (direction: 'left' | 'right') => {
    const el = carouselRef.current;
    if (!el) return;
    // Scroll by ~80% of the visible container so the next card snaps cleanly
    // to the leading edge instead of leaving a sliver of the previous card.
    const delta = el.clientWidth * 0.8;
    el.scrollBy({ left: direction === 'right' ? delta : -delta, behavior: 'smooth' });
  };
  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const n = searchNumber.trim();
    if (!n) return;
    // Forward just_signed_in=1 when the user is completing the
    // welcome-flow handoff. Lets the kid page&rsquo;s ClaimGate render
    // the &ldquo;you just signed in&rdquo; treatment instead of the
    // returning-visitor treatment.
    track('home_number_find');
    const suffix = welcomeFlow ? '?just_signed_in=1' : '';
    router.push(`/children/${n}${suffix}`);
  };

  return (
    <div className="min-h-screen bg-[#FFF8F0]">
      <BANNavigation currentPath="/" transparent />

      {/* ========== HERO ========== */}
      <section className="relative -mt-[72px] pt-[72px] min-h-[90vh] flex items-center">
        <div className="absolute inset-0 z-0">
          <Image
            src="/images/homepage/hero-community-group.jpg"
            alt="Women and small children from the community, sitting together in the shade of a thatched house"
            fill
            className="object-cover"
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0d0d0d]/70 via-[#0d0d0d]/40 to-[#0d0d0d]/80" />
        </div>

        {/* Sized so both doors show without scrolling on a phone
            (about 650px of page under the browser's bars) and on a
            small laptop (1366 by 768). Measured 2026-12-08: the first
            cut put Get a Shirt at the bottom edge of a phone and the
            number box below it. */}
        <div className="relative z-10 max-w-4xl mx-auto px-5 pt-2 pb-16 md:pt-8 md:pb-14 text-center">
          {/* The product, first thing on the page (Kevin, 2026-12-08):
              the back of a shirt with its number, next to a kid's face.
              One framed print holding both photos, with an arrow from
              the number to the kid, because two loose tiles over the
              background photo read as stickers (Kevin, same day). The
              shirt photo is its own tight crop, saved at full size: the
              first cut stretched a small shop photo and it was blurry.
              The sample number on the shirt, 0305, belongs to no kid.
              The line under the print says "a kid like", never that
              this number is theirs. The kid's photo is not a link:
              nobody picks a kid. */}
          <div className="relative mx-auto mb-2 sm:mb-4 w-fit bg-[#FFF8F0] p-[5px] sm:p-2 shadow-[0_20px_45px_-12px_rgba(0,0,0,0.75)]">
            <div className="flex gap-1.5 sm:gap-2">
              <figure className="w-[min(96px,15vh)] sm:w-[clamp(84px,calc(26vh_-_75px),150px)] lg:w-[clamp(84px,calc(26vh_-_75px),196px)]">
                <ShopLink
                  spot="hero-photo"
                  aria-label="See the shirts"
                  className="group relative block aspect-[4/5] overflow-hidden bg-[#efe4d0]"
                >
                  <Image
                    src="/images/homepage/number-back-pink.webp"
                    alt="A woman seen from behind in a pink Be A Number shirt. The back reads Change the World, with the number 0305 under the design."
                    fill
                    priority
                    sizes="(min-width: 1024px) 196px, (min-width: 640px) 150px, 96px"
                    className="object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                  />
                </ShopLink>
                <figcaption className="pt-1 sm:pt-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-[#0d0d0d]">
                  A Number
                </figcaption>
              </figure>
              {featuredKid && (
                <figure className="w-[min(96px,15vh)] sm:w-[clamp(84px,calc(26vh_-_75px),150px)] lg:w-[clamp(84px,calc(26vh_-_75px),196px)]">
                  <div className="relative aspect-[4/5] overflow-hidden bg-[#f5f0e8]">
                    <img
                      src={featuredKid.photo_url as string}
                      alt={featuredKid.display_name || featuredKid.first_name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <figcaption className="pt-1 sm:pt-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-[#0d0d0d]">
                    A Kid
                  </figcaption>
                </figure>
              )}
            </div>
            {featuredKid && (
              <span
                aria-hidden="true"
                className="absolute left-1/2 top-[43%] -translate-x-1/2 -translate-y-1/2 flex h-6 w-6 sm:h-8 sm:w-8 items-center justify-center rounded-full bg-[#D4A843] text-[#0d0d0d] ring-2 ring-[#FFF8F0] shadow-md"
              >
                <svg viewBox="0 0 16 16" className="h-3 w-3 sm:h-4 sm:w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 8h10M9 4l4 4-4 4" />
                </svg>
              </span>
            )}
          </div>
{/* Stays on phones too: the shirt in the photo is a sample
              with a sample number, and "a kid like" is what keeps it
              from reading as this kid's number. "Every shirt", not
              "every piece": a mug's number is on its side. */}
          <p className="text-[13px] sm:text-sm text-[#FFF8F0]/80 mb-2.5 sm:mb-5 max-w-xl mx-auto leading-snug">
            <span className="hidden sm:inline">Every shirt has a Number on the back. </span>
            {featuredKid
              ? `Every Number belongs to a kid like ${featuredKid.first_name}.`
              : 'Every Number belongs to a kid.'}
          </p>

          <h1
            className="text-[2rem] sm:text-5xl lg:text-6xl text-[#FFF8F0] mb-2 md:mb-4 leading-[1.15] tracking-tight [text-shadow:0_1px_6px_rgba(13,13,13,0.6)]"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            One shirt. One kid.<br />
            {/* Kevin 2026-07-16: this line was rewrapping to leave
                "them." alone on line three. md+ gets one unbreakable
                line; below md the nbsp in "meet them." keeps the
                only allowed wrap at "Open the bag / to meet them." */}
            <span className="md:whitespace-nowrap">
              Open the bag to meet&nbsp;them.
            </span>
          </h1>
          {/* 83¢/day: Gourville's pennies-a-day research — the same
              commitment framed daily got 52% compliance vs 30% framed
              as an annual total. Daily framing assimilates to trivial
              known expenses (a coffee, a vending machine) instead of
              comparing against big ones. One clause, biggest cheap
              lift from the 2026-07-16 conversion audit. */}
          <p className="text-base md:text-lg text-[#FFF8F0]/90 mb-4 md:mb-6 max-w-xl mx-auto leading-snug italic [text-shadow:0_1px_4px_rgba(13,13,13,0.7)]">
            The number is how you meet them.<br />
            $25 a month, about 83&cent; a day, is how you stay.
          </p>

          {/* Welcome chip — appears only when the user has just
              completed the magic-link sign-in. The callback redirects
              to /?welcome=1&n=N and we render this band to make the
              hand-off feel personal: &ldquo;you&rsquo;re signed in, here&rsquo;s your
              Number, hit Find.&rdquo; The chip frames the Number input as
              the gateway ritual instead of a generic search box. */}
          {welcomeFlow && (
            <div className="max-w-md mx-auto mb-5">
              <div className="bg-[#D4A843]/15 border border-[#D4A843]/40 px-4 py-3 text-[#FFF8F0] text-sm text-center">
                <span className="block text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-1">
                  Welcome back
                </span>
                <span className="text-[#FFF8F0]/90">
                  Your Number is loaded. Hit Find to go to your kid.
                </span>
              </div>
            </div>
          )}

          {/* Two doors, the same size (Kevin, 2026-12-08). The big box
              used to ask for a shirt number, which only someone who has
              already bought can answer, and a new visitor got a small
              link under it. Now the new visitor's door and the buyer's
              door sit side by side, each with a gold button. Someone
              who has just signed in gets the number door first. */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-4 max-w-2xl mx-auto text-left">
            <div className={`flex flex-col bg-[#0d0d0d]/55 border border-[#FFF8F0]/15 p-3 md:p-4 ${welcomeFlow ? 'order-2' : ''}`}>
              <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-2">No Number yet?</p>
              <ShopLink
                spot="hero-button"
                className="block w-full text-center px-6 py-4 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors shadow-2xl"
              >
                Get a Shirt
              </ShopLink>
              <p className="hidden md:block text-xs text-[#FFF8F0]/70 mt-2.5 leading-snug">
                From $25. Your Number comes printed on it.
              </p>
            </div>

            <div className="flex flex-col bg-[#0d0d0d]/55 border border-[#FFF8F0]/15 p-3 md:p-4">
              <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-2">Have a Number?</p>
              {/* Search box wrapped in a relative shimmer host. A single
                  diagonal gold sweep fires ~1.2s after mount so the user
                  has time to read the headline before the affordance
                  announces itself. One pass, no loop — a marketing hero
                  shouldn't feel like a banner ad. Same shimmer language
                  we use on the in-page "Sponsoring monthly?" banner, so
                  the visual gesture stays consistent across the site. */}
              <form
                onSubmit={handleSearch}
                className="ban-search-shimmer-host flex w-full shadow-2xl rounded-sm overflow-hidden relative"
              >
                <style>{`
                  @keyframes banSearchShimmer {
                    0% {
                      transform: translateX(-120%) skewX(-18deg);
                      opacity: 0;
                    }
                    15% { opacity: 1; }
                    85% { opacity: 1; }
                    100% {
                      transform: translateX(120%) skewX(-18deg);
                      opacity: 0;
                    }
                  }
                  .ban-search-shimmer-host::after {
                    content: '';
                    position: absolute;
                    top: 0;
                    bottom: 0;
                    left: 0;
                    width: 40%;
                    background: linear-gradient(
                      90deg,
                      transparent 0%,
                      rgba(255, 230, 150, 0.0) 20%,
                      rgba(255, 230, 150, 0.85) 50%,
                      rgba(255, 230, 150, 0.0) 80%,
                      transparent 100%
                    );
                    pointer-events: none;
                    animation: banSearchShimmer 1.8s ease-out 1.2s both;
                    /* On top of the input + button (which sit at z-10),
                       so the highlight actually paints over their
                       opaque backgrounds. mix-blend-mode: screen
                       lightens whatever's beneath rather than
                       obscuring it, so the input text and Find label
                       stay readable as the sweep passes. */
                    mix-blend-mode: screen;
                    z-index: 30;
                  }
                `}</style>
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchNumber}
                  onChange={e => setSearchNumber(e.target.value.replace(/[^0-9]/g, ''))}
                  // Numeric keypad on phones — this is the single most
                  // important input on the site and it was popping the
                  // full alpha keyboard on iOS/Android.
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  aria-label="Your Shirt Number"
                  placeholder="Your Shirt Number"
                  className="relative z-10 flex-1 min-w-0 px-4 py-4 text-base text-[#0d0d0d] bg-white placeholder-[#999] focus:outline-none"
                />
                <button
                  type="submit"
                  className="relative z-10 px-7 py-4 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors"
                >
                  Find
                </button>
              </form>
              <p className="hidden md:block text-xs text-[#FFF8F0]/70 mt-2.5 leading-snug">
                Type the Number from your shirt to meet your kid.
              </p>
            </div>
          </div>
        </div>

        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-10">
          <div className="w-5 h-9 rounded-full border border-[#FFF8F0]/20 flex items-start justify-center p-2">
            <div className="w-0.5 h-2 bg-[#FFF8F0]/30 rounded-full animate-bounce" />
          </div>
        </div>
      </section>

      {/* Under the hero, so both doors keep the first screen. */}
      <ChristmasStrip />

      {/* ========== TRUST BAR ========== */}
      <section className="bg-white border-b border-[#e8e0d4] py-5">
        <div className="max-w-5xl mx-auto px-5 flex flex-wrap items-center justify-center gap-x-10 gap-y-2 text-sm text-[#999]">
          <span className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D4A843]" />
            501(c)(3) Registered
          </span>
          <span className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D4A843]" />
            $25/month Sponsorship
          </span>
          {/* The number the next shirt gets, the same one the shop
              shows (Kevin, 2026-12-08: it was a count of Numbers we
              could point to, 97, which read small beside #0400).
              Hidden when there is no number to show. */}
          {nextUp != null && (
            <span className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D4A843]" />
              <span>
                Next Number out: <strong className="text-[#0d0d0d] font-semibold tabular-nums">{numberLabel(nextUp)}</strong>
              </span>
            </span>
          )}
        </div>
      </section>

      {/* ========== THE SHOP, IN FOUR TILES ==========
          The page said "shirt, $25" and nothing else, while the shop
          has hoodies, kids' pieces and gifts (Kevin, 2026-12-08). One
          tile per shelf, each a photo, a lowest price and a link
          straight to that shelf (src/lib/home-tiles.ts). */}
      {tiles.length > 0 && (
        <section className="py-16 md:py-20 px-5 bg-white border-b border-[#e8e0d4]">
          <div className="max-w-5xl mx-auto">
            <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.3em] mb-5 text-center">The Shop</p>
            <h2
              className="text-3xl md:text-4xl text-[#0d0d0d] mb-10 text-center leading-snug"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              Every piece comes with a Number.
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-5">
              {tiles.map(t => (
                <ShopLink
                  key={t.spot}
                  spot={t.spot}
                  href={t.href}
                  className="group flex flex-col border border-[#e8e0d4] bg-[#fffdf8] hover:border-[#0d0d0d] transition-colors"
                >
                  {t.photo && (
                    <Image
                      src={t.photo}
                      alt=""
                      width={400}
                      height={400}
                      sizes="(min-width: 768px) 240px, 45vw"
                      className="w-full h-auto aspect-square object-contain p-2"
                    />
                  )}
                  <span className="px-3 pt-1 pb-3 text-center">
                    <span className="block text-sm font-bold text-[#0d0d0d] group-hover:underline">{t.label}</span>
                    <span className="block text-xs text-[#666] mt-0.5">From ${t.from}</span>
                  </span>
                </ShopLink>
              ))}
            </div>
            <div className="mt-8 max-w-xl mx-auto text-center">
              <p className="text-base text-[#444] leading-relaxed">
                Giving one this Christmas? Whoever opens it types the Number in here and meets the kid it belongs to.
              </p>
              <ArriveBy className="mt-3 text-sm text-[#777] leading-snug" />
            </div>
          </div>
        </section>
      )}

      {/* ========== THE CHILDREN ========== */}
      <section className="py-24 px-5 bg-[#FFF8F0]">
        <div className="max-w-3xl mx-auto text-center mb-16">
          <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.3em] mb-6">The Children</p>
          <h2
            className="text-3xl md:text-4xl text-[#0d0d0d] mb-8 leading-snug"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            They have names and stories.
          </h2>
          {/* Story, not inventory (audit finding #6): the feature
              list (letters, photos, report card, newsletter) already
              lives in How It Works III — repeating it here made the
              kids read like a product spec. Two sentences, then the
              faces. */}
          <p className="text-[#777] max-w-lg mx-auto leading-relaxed text-lg">
            Every Number on every Shirt belongs to a real kid at a small school
            in Northern Uganda. You don&rsquo;t choose them. The Number
            on your shirt decides who you meet.
          </p>
        </div>

        {/* ── Featured kid ─────────────────────────────────────────
            One face at full weight before the crowd. Identifiable-
            victim research: a single named child out-earns any group
            — the crowd below stays as proof-of-realness, this is the
            one to fall for. Rotates hourly with the ISR shuffle.
            PASSIVE by design (same rule as the carousel cards): no
            link into her bio, no number badge, nothing that reads as
            "sponsor THIS kid." People cannot choose a kid — the
            Number on the shirt decides. The only door is /shirts. */}
        {featuredKid && (
          <div className="max-w-4xl mx-auto mb-14 md:mb-20">
            <div className="bg-white border border-[#e8e0d4] md:flex shadow-[0_2px_16px_rgba(184,150,66,0.08)]">
              <div className="md:w-[44%] shrink-0">
                <div className="aspect-[4/5] bg-[#f5f0e8] overflow-hidden relative h-full w-full">
                  <img
                    src={featuredKid.photo_url as string}
                    alt={featuredKid.display_name || featuredKid.first_name}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
              <div className="p-8 md:p-12 flex flex-col justify-center text-left">
                <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.3em] mb-4">
                  Meet one of them
                </p>
                <h3
                  className="text-3xl md:text-4xl text-[#0d0d0d] mb-2"
                  style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
                >
                  {featuredKid.display_name || featuredKid.first_name}
                </h3>
                <p className="text-sm text-[#999] mb-5">
                  {[
                    featuredKid.age ? `Age ${featuredKid.age}` : null,
                    featuredKid.grade_class
                      ? isGradeCode(featuredKid.grade_class)
                        ? gradeLabelForSponsor(featuredKid.grade_class as GradeCode)
                        : featuredKid.grade_class
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {featuredKid.fun_fact && (
                  <p
                    className="text-lg md:text-xl text-[#333] leading-relaxed italic mb-6 text-balance"
                    style={{ fontFamily: 'var(--font-lora), serif' }}
                  >
                    &ldquo;{featuredKid.fun_fact}&rdquo;
                  </p>
                )}
                <p className="text-sm text-[#777] leading-relaxed mb-6">
                  You can&rsquo;t pick {featuredKid.first_name}. But a kid just
                  as real is on the other end of every shirt.
                </p>
                <div>
                  <ShopLink
                    spot="featured-kid"
                    className="inline-block px-8 py-3.5 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors"
                  >
                    Get a Shirt, meet yours
                  </ShopLink>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Roster kicker — the crowd is demoted to evidence. */}
        {featuredKid && carouselKids.length > 0 && (
          <p className="text-center text-sm text-[#999] mb-6">
            &hellip;and {carouselKids.length} more at the campus
          </p>
        )}

        {childrenWithPhotos.length === 0 ? (
          <div className="text-center py-16 bg-white border border-[#e8e0d4] max-w-md mx-auto">
            <p className="text-[#0d0d0d] text-lg mb-2 font-medium">New profiles coming soon.</p>
            <p className="text-[#999] text-sm mb-8 px-6">
              Get a shirt now and we&rsquo;ll introduce you to your kid as soon as their profile is ready.
            </p>
            <ShopLink
              spot="roster-empty"
              className="inline-block px-6 py-3 bg-[#D4A843] text-[#0d0d0d] font-bold text-sm uppercase tracking-wider hover:bg-[#c49a3a] transition-colors"
            >
              Get a Shirt
            </ShopLink>
          </div>
        ) : (
          <div className="relative max-w-6xl mx-auto">
            {/* Arrow controls — desktop only. Mobile users swipe the native scroll. */}
            <button
              type="button"
              onClick={() => scrollCarousel('left')}
              aria-label="Previous children"
              className="hidden md:flex absolute -left-2 lg:-left-6 top-1/2 -translate-y-1/2 z-10 w-12 h-12 items-center justify-center bg-white border border-[#e8e0d4] text-[#0d0d0d] hover:border-[#D4A843] hover:text-[#D4A843] transition-colors shadow-sm"
            >
              <span className="text-2xl leading-none" aria-hidden="true">&lsaquo;</span>
            </button>
            <button
              type="button"
              onClick={() => scrollCarousel('right')}
              aria-label="Next children"
              className="hidden md:flex absolute -right-2 lg:-right-6 top-1/2 -translate-y-1/2 z-10 w-12 h-12 items-center justify-center bg-white border border-[#e8e0d4] text-[#0d0d0d] hover:border-[#D4A843] hover:text-[#D4A843] transition-colors shadow-sm"
            >
              <span className="text-2xl leading-none" aria-hidden="true">&rsaquo;</span>
            </button>

            {/*
              Horizontal snap-scroll track. The negative horizontal margin on
              mobile lets cards bleed to the screen edge so the first and last
              don't feel boxed-in by the section's padding; on md+ we reset it.
              The scrollbar-hiding utility pair (Firefox + WebKit) keeps the
              visual clean without disabling keyboard scroll.
            */}
            <div
              ref={carouselRef}
              className="flex gap-6 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-6 -mx-5 px-5 md:mx-0 md:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {carouselKids.map(child => {
                const displayName = child.display_name || child.first_name;
                const photoUrl = child.photo_url as string;
                return (
                  // Passive card — no link. The carousel is social
                  // proof / texture, not a kid-browser. The brand
                  // mechanic (core_model.md §0) is: shirt → reveal
                  // → kid. Letting a visitor click into a specific
                  // kid&rsquo;s bio before they have a shirt turns the
                  // funnel into the conventional pick-a-kid model
                  // BAN deliberately isn&rsquo;t. The single CTA below
                  // routes everyone to /shirts.
                  <div
                    key={child.id}
                    className="snap-start shrink-0 w-[280px] sm:w-[320px] bg-white overflow-hidden border border-[#e8e0d4]"
                  >
                    <div className="aspect-[4/5] bg-[#f5f0e8] overflow-hidden relative">
                      <img
                        src={photoUrl}
                        alt={displayName}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-5">
                      <h3
                        className="text-xl text-[#0d0d0d] mb-1"
                        style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
                      >
                        {displayName}
                      </h3>
                      <div className="flex items-center gap-3 text-sm text-[#999]">
                        {child.age && <span>Age {child.age}</span>}
                        {child.age && child.grade_class && <span className="text-[#ccc]" aria-hidden="true">&middot;</span>}
                        {child.grade_class && (
                          <span>
                            {isGradeCode(child.grade_class)
                              ? gradeLabelForSponsor(child.grade_class as GradeCode)
                              : child.grade_class /* legacy fallback */}
                          </span>
                        )}
                      </div>
                      {child.fun_fact && (
                        <p className="text-sm text-[#777] italic mt-3 line-clamp-2">
                          &ldquo;{child.fun_fact}&rdquo;
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {/* Single funnel CTA below the carousel — replaces the
                per-card &ldquo;Meet them&rdquo; links so the only path to a
                specific kid&rsquo;s page is buying a shirt. */}
            <div className="mt-10 md:mt-12 text-center">
              <p className="text-base md:text-lg text-[#444] max-w-2xl mx-auto leading-relaxed">
                These are real children at a small school in Northern Uganda.{' '}
                <ShopLink
                  spot="roster"
                  className="text-[#D4A843] font-bold hover:underline whitespace-nowrap"
                >
                  Get a shirt to meet one of them &rarr;
                </ShopLink>
              </p>
            </div>
          </div>
        )}
      </section>

      {/* ========== HOW IT WORKS ========== */}
      <section className="py-24 px-5 bg-white border-t border-[#e8e0d4]">
        <div className="max-w-5xl mx-auto">
          <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.3em] mb-6 text-center">How It Works</p>
          <h2
            className="text-3xl md:text-4xl text-[#0d0d0d] mb-20 text-center"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            It starts with a shirt.
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-16">
            <div className="text-center">
              <div className="w-14 h-14 bg-[#D4A843]/10 border border-[#D4A843]/20 flex items-center justify-center mx-auto mb-6">
                <span className="text-[#D4A843] font-bold text-lg" style={{ fontFamily: 'var(--font-lora), serif' }}>I</span>
              </div>
              <h3 className="text-lg font-semibold text-[#0d0d0d] mb-3">Get a Shirt</h3>
              <p className="text-[#777] text-sm leading-relaxed">
                Every Shirt has a Number, and every Number belongs to a Child. $25 gets you the Shirt and starts their year at the campus. Your Number is assigned when you order.
              </p>
            </div>

            <div className="text-center">
              <div className="w-14 h-14 bg-[#D4A843]/10 border border-[#D4A843]/20 flex items-center justify-center mx-auto mb-6">
                <span className="text-[#D4A843] font-bold text-lg" style={{ fontFamily: 'var(--font-lora), serif' }}>II</span>
              </div>
              <h3 className="text-lg font-semibold text-[#0d0d0d] mb-3">Meet Them</h3>
              <p className="text-[#777] text-sm leading-relaxed">
                Come back here and enter your Number. You&rsquo;ll see their face, learn their name, and read about who they are and what they dream about.
              </p>
            </div>

            <div className="text-center">
              <div className="w-14 h-14 bg-[#D4A843]/10 border border-[#D4A843]/20 flex items-center justify-center mx-auto mb-6">
                <span className="text-[#D4A843] font-bold text-lg" style={{ fontFamily: 'var(--font-lora), serif' }}>III</span>
              </div>
              <h3 className="text-lg font-semibold text-[#0d0d0d] mb-3">Stay With Them</h3>
              <p className="text-[#777] text-sm leading-relaxed">
                $25 a month, about 83&cent; a day, keeps you in their life. What it brings is right below.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ========== THE $25 A MONTH ==========
          Subscriptions are the first goal, and the monthly used to be
          one sentence in step three (Kevin, 2026-12-08). It gets its
          own band, with the four things a sponsor receives, in the
          words the shop and the kid page already use.

          Shirt-first holds: the only button is Get a Shirt, and the
          copy says where the monthly is chosen. No cadence is promised
          for letters (docs/claude/voice.md).

          Owed, and never to be faked: a photo of one real handwritten
          reply and one real report card, with the OK of the people in
          them. When they exist they go here, above the button. */}
      <section className="py-20 md:py-24 px-5 bg-[#0d0d0d]">
        <div className="max-w-5xl mx-auto">
          <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.3em] mb-5 text-center">$25 a month</p>
          <h2
            className="text-3xl md:text-4xl text-[#FFF8F0] mb-4 text-center leading-snug"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            Stay in their life.
          </h2>
          <p className="text-[#FFF8F0]/70 text-center mb-12 max-w-lg mx-auto leading-relaxed">
            The Number is how you meet your Kid. About 83&cent; a day is how you stay, and it keeps their campus running.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {STAY_BRINGS.map(b => (
              <div key={b.title} className="border border-[#FFF8F0]/15 bg-[#FFF8F0]/[0.04] p-6">
                <div className="w-8 h-px bg-[#D4A843] mb-5" />
                <h3
                  className="text-xl text-[#FFF8F0] mb-2"
                  style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
                >
                  {b.title}
                </h3>
                <p className="text-sm text-[#FFF8F0]/70 leading-relaxed">{b.line}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 text-center">
            <p className="text-sm text-[#FFF8F0]/70 max-w-lg mx-auto leading-relaxed mb-6">
              It starts with a shirt. Choose Stay when you order and shipping is free, with the first $25 thirty days later. You can also add it any time after you meet your Kid. Cancel anytime.
            </p>
            <ShopLink
              spot="monthly"
              className="inline-block px-8 py-4 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors"
            >
              Get a Shirt
            </ShopLink>
          </div>
        </div>
      </section>

      {/* ========== QUOTE BREAK ==========
          A real sponsor's sentence goes here once there is one
          (src/lib/home-proof.ts). Until then, St. John Bosco. */}
      <section className="py-20 px-5 bg-[#FFF8F0] border-t border-[#e8e0d4]">
        <div className="max-w-3xl mx-auto text-center">
          <Logo variant="cross" className="h-10 w-10 text-[#D4A843] mx-auto mb-8" />
          <blockquote
            className="text-xl md:text-2xl text-[#0d0d0d]/70 leading-relaxed"
            style={{ fontFamily: 'var(--font-lora), serif', fontStyle: 'italic' }}
          >
            &ldquo;{SPONSOR_QUOTE ? SPONSOR_QUOTE.text : 'You have not lived today until you have done something for someone who can never repay you.'}&rdquo;
          </blockquote>
          <p className="text-xs text-[#999] uppercase tracking-[0.3em] mt-4">
            {SPONSOR_QUOTE ? SPONSOR_QUOTE.by : <>St. John Bosco, Italian priest &amp; educator</>}
          </p>
        </div>
      </section>

      {/* ========== IMPACT / CAMPUS ========== */}
      <section className="py-24 px-5 bg-white border-t border-[#e8e0d4]">
        <div className="max-w-5xl mx-auto">
          <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.3em] mb-6 text-center">Where Your Money Goes</p>
          <h2
            className="text-3xl md:text-4xl text-[#0d0d0d] mb-4 text-center"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            A place they can call home.
          </h2>
          <p className="text-[#999] text-center mb-16 max-w-lg mx-auto">
            Six acres in Northern Uganda. A school, a medical center, vocational training,
            and 30 people from the community employed to run it. Your $25 keeps it going.
          </p>

          <StatsGrid />

          <div className="text-center mt-10">
            <Link
              href="/impact"
              className="inline-flex items-center gap-2 min-h-6 text-[#D4A843] font-medium text-sm hover:underline underline-offset-4 uppercase tracking-wider"
            >
              Full impact report
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
              </svg>
            </Link>
          </div>
        </div>
      </section>

      {/* ========== FINAL CTA ========== */}
      <section className="relative py-28 px-5 overflow-hidden">
        <div className="absolute inset-0 bg-[#0d0d0d]" />
        <div className="absolute inset-0 opacity-10">
          <Image
            src="/images/homepage/hero-community-group.jpg"
            alt=""
            fill
            className="object-cover"
          />
        </div>
        <div className="relative z-10 max-w-3xl mx-auto text-center">
          <div className="w-8 h-px bg-[#D4A843] mx-auto mb-10" />
          <h2
            className="text-2xl md:text-3xl text-[#FFF8F0] mb-6 leading-snug"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            Someone is waiting for you.
          </h2>
          <p className="text-[#999] mb-12 max-w-md mx-auto leading-relaxed">
            A child in Northern Uganda with a name, a classroom, and a story that&rsquo;s just getting started. Your number is how you meet them.
          </p>

          <div className="flex justify-center">
            <ShopLink
              spot="final-button"
              className="px-8 py-4 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors"
            >
              Get a Shirt
            </ShopLink>
          </div>
        </div>
      </section>

      <BANFooter />
    </div>
  );
}

/**
 * Public export. The Suspense wrapper (and its null fallback) is
 * gone: HomePageInner no longer calls useSearchParams, so nothing
 * bails out of server rendering and the hero + number input arrive
 * in the initial HTML. The old wrapper's comment claimed the
 * above-the-fold hero was "server-irrelevant content" — it was the
 * opposite: the null fallback made the entire homepage render blank
 * until hydration.
 */
export function HomePageContent({
  initialChildren,
  nextNumber = null,
}: {
  initialChildren: Child[];
  /** Numbers held today, or null when the count could not be read. */
  nextNumber?: number | null;
}) {
  return <HomePageInner initialChildren={initialChildren} nextNumber={nextNumber} />;
}

// ---------------------------------------------------------------------------
// Stats grid with animated count-up on scroll
// ---------------------------------------------------------------------------
function AnimatedStat({ end, suffix, label }: { end: number; suffix?: string; label: string }) {
  const { count } = useCountUp(end);
  return (
    <div className="bg-[#FFF8F0] border border-[#e8e0d4] p-6 text-center">
      <div
        className="text-3xl md:text-4xl text-[#D4A843] mb-1 tabular-nums"
        style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 700 }}
      >
        {count.toLocaleString()}{suffix || ''}
      </div>
      <div className="text-xs text-[#999] uppercase tracking-wider">{label}</div>
    </div>
  );
}

function StatsGrid() {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <AnimatedStat end={380} label="Students" />
      <AnimatedStat end={700} suffix="+" label="Patients Served" />
      <AnimatedStat end={68} label="Adults Trained" />
      <AnimatedStat end={30} label="Local Jobs" />
    </div>
  );
}
