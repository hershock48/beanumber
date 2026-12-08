'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Logo } from '@/components/Logo';
import { ConfettiBurst } from '@/components/ConfettiBurst';
import { clearHeldCheckout } from '@/lib/checkout-hold-client';
import { track } from '@/lib/track';
import {
  MEET_AND_STAY,
  STAY_OFFER,
  UNKNOWN_ORDER,
  confirmationCopy,
  monthlyActiveCopy,
  supportLine,
  type OrderSummary,
} from '@/lib/stay-upgrade-copy';

// The success page intentionally does NOT reveal the child here. The magic
// of Be A Number is the piece arriving with a number on it, then the
// buyer entering that number at beanumber.org and meeting the child on
// the fly. Revealing their match on a Stripe confirmation page would
// spoil the entire point of the product.
//
// /api/shirts/order-status confirms the order exists and says what is
// in it (which piece, hand-pressed or printed to order), whether the
// $25 a month rides with it, and whether to show the ask. The words
// come from src/lib/stay-upgrade-copy.ts. We never show the child's
// name, photo, or number on this page.

interface OrderStatus {
  shirt: {
    name: string;
    color: string;
    size: string;
  } | null;
  alreadySponsoring: boolean;
  itemCount: number;
  order: OrderSummary;
  /** Pieces that carried the $25 a month at checkout. */
  monthlyCount: number;
  /** The $25 a month was added from this page after paying (Stripe says so). */
  stayAdded: boolean;
  /** Show the "Stay in their life." ask. */
  offerStay: boolean;
  paid: boolean;
}

/** What we show when the order could not be read: nothing is claimed about it. */
const UNREAD: OrderStatus = {
  shirt: null,
  alreadySponsoring: false,
  itemCount: 1,
  order: UNKNOWN_ORDER,
  monthlyCount: 0,
  stayAdded: false,
  offerStay: false,
  paid: false,
};

export function ShirtSuccessClient() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('session_id');

  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Paid: the held-number countdown on /shirts is done.
  useEffect(() => {
    clearHeldCheckout();
  }, []);

  useEffect(() => {
    if (!sessionId) {
      setError('Missing order reference. If you completed a purchase, check your email for a confirmation.');
      return;
    }

    // Memo §2 one-tap prerequisite: persist a long-lived cookie tying
    // this browser to the shirt purchase session. Days/weeks later when
    // the buyer comes back to /children/[number] to meet their child,
    // the page reads this cookie, looks up the Donation, and threads the
    // buyer's Stripe Customer ID into the sponsor checkout — so the
    // "Yes, stay with [name]" button uses the saved payment method
    // instead of forcing a fresh card entry. Cookie holds only the
    // Stripe Checkout Session ID (recoverable, not a credential).
    //
    // Set SERVER-SIDE via /api/buyer-session, not document.cookie:
    // Safari's ITP caps JS-written cookies at 7 days no matter what
    // max-age you request, and shirts take longer than a week to
    // arrive. An HTTP-set cookie gets the full 90 days on iOS too.
    // Fire-and-forget — the order confirmation must render regardless.
    if (sessionId.startsWith('cs_')) {
      fetch('/api/buyer-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      }).catch(() => {
        // Non-fatal: the buyer can still claim via /signin later.
      });
    }

    let cancelled = false;

    async function load() {
      try {
        const res = await fetch(
          '/api/shirts/order-status?session_id=' + encodeURIComponent(sessionId!),
          { cache: 'no-store' }
        );

        if (!res.ok) {
          if (cancelled) return;
          setError('We could not find that order. Check your email for a confirmation.');
          return;
        }

        const data = await res.json();
        if (cancelled) return;

        setStatus({
          shirt: data.shirt || null,
          alreadySponsoring: !!data.alreadySponsoring,
          itemCount: data.itemCount || 1,
          order: data.order || UNKNOWN_ORDER,
          monthlyCount: data.monthlyCount || 0,
          stayAdded: !!data.stayAdded,
          offerStay: !!data.offerStay,
          paid: !!data.paid,
        });
      } catch {
        if (cancelled) return;
        // Network hiccup — fall through to generic confirmation. The user's
        // order is fine; we just couldn't fetch the spec. They'll still get
        // the email.
        setStatus(UNREAD);
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // Count the purchase (src/lib/track.ts) once the order is confirmed.
  // Once per order in this tab: the page loads again when the buyer comes
  // back from the monthly checkout, and that is not a second purchase.
  useEffect(() => {
    if (!status?.paid || !sessionId) return;
    const key = 'ban_purchase_counted_' + sessionId;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      // No storage: count it anyway.
    }
    track('purchase', { count: status.itemCount, monthly: status.monthlyCount > 0 });
  }, [status, sessionId]);

  if (error) {
    return <ShippingConfirmation status={UNREAD} sessionId={null} note={error} />;
  }

  // Brief loading state — the API call is fast, so this rarely sticks.
  if (!status) {
    return (
      <div className="text-center py-12">
        <div className="inline-flex items-center gap-3 text-[#aaa] text-sm">
          <span className="w-4 h-4 border-2 border-[#D4A843] border-t-transparent rounded-full animate-spin" />
          Loading your order…
        </div>
      </div>
    );
  }

  return <ShippingConfirmation status={status} sessionId={sessionId} />;
}

// ---------------------------------------------------------------------------
// The single confirmation view. No child reveal. The reveal happens when
// the piece arrives and the buyer enters their number at /children/{n}.
// ---------------------------------------------------------------------------

function ShippingConfirmation({
  status,
  sessionId,
  note,
}: {
  status: OrderStatus;
  sessionId: string | null;
  note?: string;
}) {
  const { shirt, alreadySponsoring } = status;
  const copy = confirmationCopy(status.order);
  const monthly = monthlyActiveCopy({ stayAdded: status.stayAdded, monthlyCount: status.monthlyCount });

  return (
    <div>
      {/* Confetti on successful orders (not error state) */}
      {!note && <ConfettiBurst />}
      {/* Hero */}
      <div className="text-center mb-10">
        <Logo variant="cross" className="w-14 h-14 text-[#D4A843] mx-auto mb-8" />

        <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-4">
          Order confirmed
        </p>

        <h1
          className="text-3xl md:text-4xl text-[#0d0d0d] mb-3"
          style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
        >
          {copy.headline}
        </h1>

        <p
          className="text-lg text-[#0d0d0d] mb-5 italic max-w-md mx-auto leading-snug"
          style={{ fontFamily: 'var(--font-lora), serif' }}
        >
          {MEET_AND_STAY}
        </p>

        <p className="text-base text-[#555] leading-relaxed max-w-md mx-auto mb-4">
          {copy.lead}
        </p>

        <p className="text-[#777] leading-relaxed max-w-md mx-auto">
          {supportLine(alreadySponsoring)}
        </p>

        {shirt && (
          <p className="text-[#aaa] text-sm mt-6">
            {shirt.name}
            {shirt.color ? ' · ' + shirt.color : ''}
            {shirt.size ? ' · Size ' + shirt.size : ''}
          </p>
        )}
      </div>

      {/* The ask: a paid order with no $25 a month on it */}
      {status.offerStay && !alreadySponsoring && sessionId && !note && (
        <StayOffer sessionId={sessionId} />
      )}

      {/* Monthly sponsorship confirmation — only if they opted in */}
      {alreadySponsoring && (
        <div className="bg-white border border-[#e8e0d4] p-7 md:p-8 mb-10">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mb-3">
            {monthly.label}
          </p>
          <h3
            className="text-xl text-[#0d0d0d] mb-3"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            {monthly.heading}
          </h3>
          <p className="text-[#666] text-sm leading-relaxed mb-3">
            {monthly.charge}
          </p>
          <p className="text-[#666] text-sm leading-relaxed mb-3">
            {monthly.page}
          </p>
          <p className="text-[#888] text-xs leading-relaxed">
            Cancel anytime. Email Kevin@beanumber.org, no questions
            asked.
          </p>
        </div>
      )}

      {/* What happens next */}
      <div className="bg-white border border-[#e8e0d4] p-7 mb-10">
        <h3
          className="text-lg text-[#0d0d0d] mb-4"
          style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
        >
          What happens next
        </h3>
        <div className="space-y-4 text-left">
          <Step num="I">{copy.steps[0]}</Step>
          <Step num="II">{copy.steps[1]}</Step>
          <Step num="III">{copy.steps[2]}</Step>
        </div>
        {/* A gift takes about two weeks to make. The card is something
            to hand over in the meantime (/gift/card). It shows no number. */}
        {!note && (
          <p className="mt-5 pt-4 border-t border-[#e8e0d4] text-sm text-[#555] leading-relaxed">
            Is it a gift?{' '}
            <Link href="/gift/card" className="font-semibold text-[#0d0d0d] underline underline-offset-2">
              Print a card to hand over while it is being made.
            </Link>
          </p>
        )}
      </div>

      {note && (
        <p className="text-[#bbb] text-xs mb-10 max-w-sm mx-auto text-center">{note}</p>
      )}

      {/* Tell someone + Follow the story */}
      <TellSomeone flow={alreadySponsoring ? 'shirt_sponsor' : 'shirt'} />

      {/* Bottom nav */}
      <div className="text-center mt-10">
        <div className="flex flex-col sm:flex-row gap-4 justify-center mb-8">
          <Link
            href="/impact"
            className="px-8 py-4 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors"
          >
            See the Impact
          </Link>
          <Link
            href="/founder"
            className="px-8 py-4 bg-transparent text-[#0d0d0d] font-bold uppercase tracking-wider text-sm border border-[#e8e0d4] hover:border-[#D4A843]/50 transition-colors"
          >
            Read the Story
          </Link>
        </div>

        <p className="text-xs text-[#bbb]">
          Questions? Email{' '}
          <a
            href="mailto:kevin@beanumber.org"
            className="text-[#D4A843] hover:underline"
          >
            kevin@beanumber.org
          </a>
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The ask. Someone who paid without the $25 a month gets it once more,
// right under the hero. One button: it opens a Stripe checkout for the
// monthly alone (/api/shirts/add-stay), first charge 30 days out, and
// Stripe sends them back here. It names no number and no kid.
// ---------------------------------------------------------------------------

function StayOffer({ sessionId }: { sessionId: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    track('stay_offer_view');
  }, []);

  async function sayYes() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    track('stay_offer_click');
    try {
      const res = await fetch('/api/shirts/add-stay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      // Already added (a second tab, a double tap): show them that.
      if (data.alreadyAdded) {
        window.location.reload();
        return;
      }
      setFailed(true);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  return (
    <div className="bg-[#0d0d0d] p-7 md:p-9 mb-10 text-center">
      <h2
        className="text-2xl md:text-3xl text-white mb-3"
        style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
      >
        {STAY_OFFER.heading}
      </h2>
      <p className="text-[#ddd] leading-relaxed max-w-md mx-auto mb-3">
        {STAY_OFFER.body}
      </p>
      <p className="text-[#aaa] text-sm leading-relaxed max-w-md mx-auto mb-6">
        {STAY_OFFER.terms}
      </p>
      <button
        type="button"
        onClick={sayYes}
        disabled={busy}
        className="px-8 py-4 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors disabled:opacity-60"
      >
        {busy ? 'Opening…' : STAY_OFFER.button}
      </button>
      {failed && (
        <p className="text-[#ddd] text-sm mt-4" role="alert">
          {STAY_OFFER.failed}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tell someone + Follow the story
// ---------------------------------------------------------------------------

// What the buyer shares, in their own voice. It fits any piece (a mug
// has no tag), and a buyer who also took the monthly says so.
const SHARE_MESSAGES: Record<string, string> = {
  shirt:
    'I ordered from beanumber.org. Everything they make carries a number, and every number belongs to a real kid in Northern Uganda. When mine arrives, I look up my number and meet my kid. Check it out.',
  shirt_sponsor:
    'I ordered from beanumber.org and started sponsoring a kid there. $25/month supports school, meals, and medical care at a campus in Northern Uganda. Worth a look.',
  sponsor:
    'I started sponsoring a child through beanumber.org. $25/month supports school, meals, and medical care at a campus in Northern Uganda. Worth a look.',
};

function TellSomeone({ flow }: { flow: 'shirt' | 'shirt_sponsor' | 'sponsor' }) {
  const [copied, setCopied] = useState(false);
  const message = SHARE_MESSAGES[flow];

  async function handleShare() {
    // Try native share (mobile), fall back to clipboard
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ text: message, url: 'https://www.beanumber.org' });
        return;
      } catch {
        // User cancelled or share failed — fall through to clipboard
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(message);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch {
        // Clipboard failed silently
      }
    }
  }

  return (
    <div className="bg-white border border-[#e8e0d4] p-7 md:p-8">
      <div className="flex flex-col sm:flex-row gap-6 sm:gap-8">
        {/* Tell someone */}
        <div className="flex-1">
          <h3
            className="text-lg text-[#0d0d0d] mb-2"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            Tell someone
          </h3>
          <p className="text-[#666] text-sm leading-relaxed mb-4">
            Know someone who&rsquo;d care about this? Share it however you want: text, DM, post.
          </p>
          <button
            onClick={handleShare}
            className="px-5 py-2.5 bg-[#0d0d0d] text-white text-sm font-semibold hover:bg-[#333] transition-colors"
          >
            {copied ? 'Copied to clipboard' : 'Share'}
          </button>
        </div>

        {/* Divider */}
        <div className="hidden sm:block w-px bg-[#e8e0d4]" />
        <div className="sm:hidden h-px bg-[#e8e0d4]" />

        {/* Follow the story */}
        <div className="flex-1">
          <h3
            className="text-lg text-[#0d0d0d] mb-2"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            Follow the story
          </h3>
          <p className="text-[#666] text-sm leading-relaxed mb-4">
            See the kids, the campus, the shirts in the wild.
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href="https://instagram.com/beanumber_"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 border border-[#e8e0d4] text-[#0d0d0d] text-sm font-semibold hover:border-[#D4A843]/50 transition-colors"
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
              </svg>
              Instagram
            </a>
            <a
              href="https://www.facebook.com/beanumber"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 border border-[#e8e0d4] text-[#0d0d0d] text-sm font-semibold hover:border-[#D4A843]/50 transition-colors"
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
              </svg>
              Facebook
            </a>
            <a
              href="https://www.tiktok.com/@beanumber"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 border border-[#e8e0d4] text-[#0d0d0d] text-sm font-semibold hover:border-[#D4A843]/50 transition-colors"
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 00-.79-.05A6.34 6.34 0 003.15 15.2a6.34 6.34 0 0010.86 4.48 6.3 6.3 0 001.86-4.49V8.76a8.26 8.26 0 004.84 1.56v-3.45a4.85 4.85 0 01-1.12-.18z"/>
              </svg>
              TikTok
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

function Step({ num, children }: { num: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 items-start">
      <span
        className="text-[#D4A843] font-bold text-sm mt-0.5 flex-shrink-0 w-6"
        style={{ fontFamily: 'var(--font-lora), serif' }}
      >
        {num}
      </span>
      <p className="text-[#666] text-sm leading-relaxed">{children}</p>
    </div>
  );
}
