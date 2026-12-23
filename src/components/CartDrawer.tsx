'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useCart } from './CartContext';
import { clearHeldCheckout, readHeldCheckout, saveHeldCheckout, secondsLeft } from '@/lib/checkout-hold-client';
import { CUSTOM_NUMBER_PREMIUM, canPickNumber } from '@/lib/custom-numbers';
import { getProduct } from '@/lib/products';
import { cartLeaders } from '@/lib/shared-numbers';
import { pieceName } from '@/lib/printful/shipped-email';
import { giftIdeas } from '@/lib/gift-ideas';
import { MOCKUP_PANEL, mockupPhoto } from '@/lib/mockups';
import { NumberPicker } from './NumberPicker';
import { numberLabel, useNextUp } from './useNextUp';
import { canApplyPromoToCart, discountedAmountCents } from '@/lib/promo-codes';
import { isFreeShippingWindowActive } from '@/lib/free-shipping-window';
import { SHIPPING_DOLLARS, shippingDollarsFor } from '@/lib/shipping';
import { track } from '@/lib/track';

/** "$33" for whole dollars, "$29.75" when a code leaves cents. */
function money(n: number): string {
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}

/** "Onyx shirt", "hoodie", "mug": the piece a sticker follows, as the cart names it. */
function leaderLabel(item: { shirtId: string; shirtName: string }): string {
  const piece = pieceName(item.shirtId);
  return getProduct(item.shirtId)?.garment === 'tee' ? `${item.shirtName} ${piece}` : piece;
}

/** "Onyx tee", "The Hoodie": a tee's name is its color, so say what it is. */
function lineName(item: { shirtId: string; shirtName: string }): string {
  return getProduct(item.shirtId)?.garment === 'tee' ? `${item.shirtName} tee` : item.shirtName;
}

/**
 * Which Number the order gets, said before checkout (2026-12-23). The
 * shop shows "Next shirt out" at the top of the page, but the cart never
 * said it, and the Number is the reason people buy. Its own component so
 * the live read only runs while the cart is open.
 */
function NumberLine({ count }: { count: number }) {
  const nextUp = useNextUp();
  // Numbers an earlier checkout from this tab still holds come back to this one.
  const held = readHeldCheckout();
  const mono = { fontFamily: '"Courier New", ui-monospace, monospace' };
  if (held && secondsLeft(held) > 0 && held.numbers.length === count) {
    return (
      <p className="text-sm text-[#0d0d0d]" role="status">
        <span className="font-bold" style={mono}>{held.numbers.map(numberLabel).join(', ')}</span>{' '}
        {count === 1 ? 'is' : 'are'} held for you.
      </p>
    );
  }
  if (nextUp == null) return null;
  return (
    <p className="text-sm text-[#0d0d0d]" role="status">
      {count === 1 ? 'Your Number will be ' : 'Your Numbers start at '}
      <span className="font-bold" style={mono}>{numberLabel(nextUp)}</span>. Checkout holds {count === 1 ? 'it' : 'them'} for you.
    </p>
  );
}

export function CartDrawer() {
  const {
    items,
    addItem,
    removeItem,
    toggleMonthly,
    setCustomNumber,
    clearCart,
    isOpen,
    setIsOpen,
    totalOneTime,
    totalMonthly,
    shippingCost,
    isMonthlySponsor,
    isSignedIn,
    totalWithShipping,
    totalWithShippingDiscounted,
    itemCount,
    refCode,
    promoCodeRaw,
    setPromoCode,
    promo,
  } = useCart();
  const leaders = cartLeaders(items);
  // Gifts the cart offers above the total (src/lib/gift-ideas.ts).
  const gifts = giftIdeas(items.map(i => i.shirtId));
  // A sticker added now would carry another piece's number, or its own.
  const stickerLeaderAt = cartLeaders([...items, { shirtId: 'sticker' }])[items.length];
  const stickerLeader = stickerLeaderAt != null ? items[stickerLeaderAt] : null;
  // "Shirts" until the cart holds something that is not one.
  const allShirts = items.every(i => pieceName(i.shirtId) === 'shirt');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Codeable-by-the-user input for the &ldquo;Have a code?&rdquo; fallback
  // when they didn&rsquo;t arrive via the /shirts?code=X magic URL.
  const [codeInputOpen, setCodeInputOpen] = useState(false);
  const [codeInputValue, setCodeInputValue] = useState('');
  // Optional buyer name — 2026-07-10 middle-path fix. Blank goes
  // through as "Anonymous" per Kevin's call, so we don't kill any
  // conversion. When they DO type something, the webhook prefers
  // this over the Stripe cardholder name so the confirmation email
  // (and Kevin's admin panel) shows the name they actually chose.
  const [buyerName, setBuyerName] = useState('');

  async function handleCheckout() {
    if (items.length === 0) return;
    setLoading(true);
    setError(null);
    track('checkout_start', { monthly: items.some(i => i.continueMonthly), count: items.length });
    const previous = readHeldCheckout();

    try {
      const res = await fetch('/api/create-cart-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map(i => ({
            shirtId: i.shirtId,
            color: i.color,
            size: i.size,
            continueMonthly: i.continueMonthly,
            ...(i.customNumber != null ? { customNumber: i.customNumber } : {}),
          })),
          ...(buyerName.trim() ? { name: buyerName.trim() } : {}),
          ...(refCode ? { ref_code: refCode } : {}),
          // Send the raw promo code to the server even when the
          // current cart shape rejects it — the API re-validates
          // against the SAME canApplyPromoToCart helper. If the cart
          // shape changed between page load and checkout (user
          // toggled monthly on), the server&rsquo;s rejection is the
          // authoritative one.
          ...(promo?.applicable
            ? { promo_code: promo.code.code }
            : {}),
          // An earlier checkout from this tab: the server closes it and
          // hands its held numbers straight to this one.
          ...(previous ? { previous_session_id: previous.sessionId } : {}),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        // A picked number someone else got first: let it go on that line.
        if (typeof data.customNumber === 'number') {
          const line = items.find(i => i.customNumber === data.customNumber);
          if (line) setCustomNumber(line.id, null);
        }
        throw new Error(data.error || 'Something went wrong.');
      }

      if (data.held && data.sessionId && data.url) {
        saveHeldCheckout({ sessionId: data.sessionId, url: data.url, numbers: data.held.numbers, expiresAt: data.held.expiresAt });
      } else {
        clearHeldCheckout();
      }

      if (data.url) {
        window.location.href = data.url;
      }
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  // Keyboard: the panel is a dialog. Focus moves into it when it opens, Tab
  // stays inside it, Escape closes it, and focus goes back to the button
  // that opened it. Without this, Tab walks the page hidden behind the panel.
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const stops = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(el => el.offsetParent !== null);
      if (stops.length === 0) return;
      const first = stops[0];
      const last = stops[stops.length - 1];
      const at = document.activeElement;
      if (!panel.contains(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [isOpen, setIsOpen]);

  if (!isOpen) return null;

  const monthlyCount = items.filter(i => i.continueMonthly).length;
  const pickedCount = items.filter(i => i.customNumber != null).length;

  // The two ways to check out, side by side with what each charges
  // today (2026-12-07). Shipping is free with the $25 a month, so the
  // monthly choice is the cheaper one today, and the buyer used to find
  // that out one small checkbox at a time.
  // Pieces that carry their own number: a sticker riding on another
  // piece's number leaves the monthly to that piece.
  const eligible = items.filter((_, at) => leaders[at] == null);
  const hasMonthly = monthlyCount > 0;
  const numbersDollars = pickedCount * CUSTOM_NUMBER_PREMIUM;
  /** Today's charge for this cart with or without the monthly: same sums as CartContext. */
  function todayFor(withStay: boolean): number {
    const pieces = totalOneTime - numbersDollars;
    // A picked number comes with the monthly and goes with it.
    const numbers = withStay ? numbersDollars : 0;
    const code = promoCodeRaw ? canApplyPromoToCart(promoCodeRaw, { hasMonthly: withStay }) : null;
    const afterCode = code?.ok ? discountedAmountCents(pieces * 100, code.code.percentOff) / 100 : pieces;
    const shipping = shippingDollarsFor({
      itemCount,
      startsSponsorship: withStay,
      isMonthlySponsor,
      freeWindow: isFreeShippingWindowActive(),
    });
    return afterCode + numbers + shipping;
  }
  const stayToday = todayFor(true);
  const onlyToday = todayFor(false);
  // Shipping without the monthly: free for a signed-in sponsor or in a free window.
  const onlyShipping = shippingDollarsFor({
    itemCount,
    startsSponsorship: false,
    isMonthlySponsor,
    freeWindow: isFreeShippingWindowActive(),
  });
  const stayMonthly = hasMonthly ? totalMonthly : 25;
  const monthlyStarts = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const onlyLabel =
    itemCount === 1
      ? `${pieceName(items[0].shirtId).replace(/^./, c => c.toUpperCase())} only`
      : allShirts
        ? 'Shirts only'
        : 'Pieces only';

  // Pieces that get the next Number out (a picked one shows on its own line).
  const unpicked = eligible.filter(i => i.customNumber == null).length;
  // Every piece here had "+ Stay" and "only" buttons on the shop, and the
  // buyer took "only". Shipping must still be owed, or there is nothing to offer.
  const answeredOnShop =
    !hasMonthly && onlyShipping > 0 && eligible.every(i => getProduct(i.shirtId)?.shelf !== 'gifts');

  function choose(stay: boolean) {
    track('cart_choice', { monthly: stay, count: itemCount });
    if (stay) {
      // One sponsorship, on the first piece. More can be added per piece below.
      if (!hasMonthly && eligible[0]) toggleMonthly(eligible[0].id);
    } else {
      items.filter(i => i.continueMonthly).forEach(i => toggleMonthly(i.id));
    }
  }

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 z-[75] transition-opacity"
        onClick={() => setIsOpen(false)}
      />

      {/* Drawer */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-drawer-title"
        className="fixed top-0 right-0 h-full w-full max-w-md bg-[#FFF8F0] shadow-2xl z-[80] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#e8e0d4]">
          <h2
            id="cart-drawer-title"
            className="text-xl text-[#0d0d0d]"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            {allShirts ? 'Your shirts' : 'Your order'} ({itemCount})
          </h2>
          <button
            ref={closeRef}
            onClick={() => setIsOpen(false)}
            className="w-8 h-8 flex items-center justify-center text-[#999] hover:text-[#0d0d0d] transition-colors cursor-pointer"
            aria-label="Close cart"
          >
            <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5">
              <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Items */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {items.length === 0 && (
            <div className="text-center py-12 space-y-4">
              <p className="text-[#999]">Your cart is empty.</p>
              <button
                onClick={() => setIsOpen(false)}
                className="text-sm font-semibold text-[#D4A843] hover:text-[#c49a3a] transition-colors cursor-pointer"
              >
                Browse shirts &rarr;
              </button>
            </div>
          )}

          {items.map((item, at) => {
            // A sticker bought with another piece carries that piece's
            // number (src/lib/shared-numbers.ts): say which, and leave
            // the $25 a month to that piece.
            const leader = leaders[at] != null ? items[leaders[at] as number] : null;
            return (
            <div key={item.id} className="border border-[#e8e0d4] bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-[#0d0d0d] text-sm">{lineName(item)}</p>
                  <p className="text-xs text-[#777] mt-0.5">
                    {[item.color !== item.shirtName ? item.color : null, item.size !== 'One size' ? item.size : null].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[#0d0d0d]">${item.price}</span>
                  <button
                    onClick={() => removeItem(item.id)}
                    className="w-6 h-6 flex items-center justify-center text-[#666] hover:text-red-600 transition-colors cursor-pointer"
                    aria-label={`Remove ${lineName(item)}`}
                  >
                    <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                      <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                    </svg>
                  </button>
                </div>
              </div>

              {leader && (
                <p className="mt-3 text-xs text-[#777]">
                  Carries the same number as your {leaderLabel(leader)}.
                </p>
              )}

              {/* Per-piece monthly toggle. With one piece the two
                  choices below the list are the toggle. */}
              {!leader && eligible.length > 1 && (
              <button
                type="button"
                onClick={() => toggleMonthly(item.id)}
                aria-pressed={item.continueMonthly}
                className={`mt-3 w-full text-left flex items-center gap-2.5 p-2.5 border transition-all cursor-pointer ${
                  item.continueMonthly
                    ? 'border-[#D4A843] bg-[#D4A843]/5'
                    : 'border-[#e8e0d4] bg-[#faf8f5] hover:border-[#D4A843]/50'
                }`}
              >
                <span
                  aria-hidden
                  className={`flex-shrink-0 w-4 h-4 border flex items-center justify-center transition-colors ${
                    item.continueMonthly
                      ? 'bg-[#D4A843] border-[#D4A843]'
                      : 'bg-white border-[#c9bfae]'
                  }`}
                >
                  {item.continueMonthly && (
                    <svg viewBox="0 0 20 20" fill="none" className="w-3 h-3 text-[#0d0d0d]">
                      <path d="M5 10l3.5 3.5L15 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-[#0d0d0d]">
                    Stay in their life
                    <span className="text-[#D4A843] ml-1.5">+$25/mo</span>
                  </p>
                </div>
              </button>
              )}

              {!leader && canPickNumber({ fulfillment: getProduct(item.shirtId)?.fulfillment, continueMonthly: item.continueMonthly }) && (
                <NumberPicker
                  value={item.customNumber}
                  onChange={n => setCustomNumber(item.id, n)}
                  takenElsewhere={items.filter(i => i.id !== item.id && i.customNumber != null).map(i => i.customNumber as number)}
                />
              )}
            </div>
            );
          })}

          {unpicked > 0 && <NumberLine count={unpicked} />}

          {/* A buyer who tapped "Shirt only" on the shop already answered
              the Stay question, so the cart does not ask it again
              (2026-12-23): one line with a way to add it. Small gifts
              have one Add button on the shop, so the cart still asks. */}
          {eligible.length > 0 && answeredOnShop && (
            <p className="text-xs text-[#777] leading-snug">
              {onlyLabel}, no monthly.{' '}
              <button
                type="button"
                onClick={() => choose(true)}
                className="underline underline-offset-2 text-[#0d0d0d] hover:text-[#D4A843] cursor-pointer py-2"
              >
                Add Stay for $25 a month
              </button>{' '}
              and shipping is free.
            </p>
          )}

          {/* The two ways to check out, with today's price on each. */}
          {eligible.length > 0 && !answeredOnShop && (
            <div className="pt-2">
              <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.2em] mb-2">Stay in their life?</p>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Stay in their life?">
                {([
                  {
                    stay: true,
                    title: 'Stay',
                    today: stayToday,
                    lines: ['Free shipping', `Then $${stayMonthly}/mo from ${monthlyStarts}`],
                  },
                  {
                    stay: false,
                    title: onlyLabel,
                    today: onlyToday,
                    lines: [onlyShipping > 0 ? `Includes $${SHIPPING_DOLLARS} shipping` : 'Free shipping', 'No monthly'],
                  },
                ] as const).map(option => {
                  const picked = option.stay === hasMonthly;
                  return (
                    <button
                      key={option.title}
                      type="button"
                      role="radio"
                      aria-checked={picked}
                      onClick={() => {
                        if (!picked) choose(option.stay);
                      }}
                      className={`text-left p-3 border-2 transition-colors cursor-pointer ${
                        picked
                          ? option.stay
                            ? 'border-[#D4A843] bg-[#D4A843]/10'
                            : 'border-[#0d0d0d] bg-white'
                          : 'border-[#e8e0d4] bg-white hover:border-[#D4A843]/60'
                      }`}
                    >
                      <span className="flex items-center gap-2 mb-1.5">
                        <span
                          aria-hidden
                          className={`flex-shrink-0 w-4 h-4 rounded-full border flex items-center justify-center ${
                            picked ? 'border-[#0d0d0d]' : 'border-[#c9bfae]'
                          }`}
                        >
                          {picked && <span className="w-2 h-2 rounded-full bg-[#0d0d0d]" />}
                        </span>
                        <span className="text-xs font-bold uppercase tracking-wider text-[#0d0d0d]">{option.title}</span>
                      </span>
                      <span
                        className="block text-xl text-[#0d0d0d] leading-tight"
                        style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 700 }}
                      >
                        {money(option.today)} today
                      </span>
                      {option.lines.map(line => (
                        <span key={line} className="block text-xs text-[#666] leading-snug mt-0.5">
                          {line}
                        </span>
                      ))}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-[#777] leading-snug mt-2">
                Stay is $25 a month. Write to your Kid and see their handwritten replies, plus photos,
                report cards, and campus updates. Cancel anytime.
              </p>
            </div>
          )}

          {/* Add a gift: one tap, no size to pick. */}
          {gifts.length > 0 && (
            <div className="pt-2">
              <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.2em] mb-2">Add a gift</p>
              <div className="space-y-2">
                {gifts.map(gift => {
                  const color = gift.colors[0];
                  const photo = mockupPhoto(gift.id, color.name, 'front');
                  return (
                    <div key={gift.id} className="flex items-center gap-3 border border-[#e8e0d4] bg-white p-2.5">
                      <div className="w-12 h-12 flex-shrink-0 flex items-center justify-center" style={{ backgroundColor: MOCKUP_PANEL }}>
                        {photo && <Image src={photo} alt="" width={96} height={96} className="w-full h-auto select-none" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-[#0d0d0d]">
                          {gift.name}
                          <span className="font-normal text-[#777] ml-1.5">${gift.price}</span>
                        </p>
                        <p className="text-xs text-[#777]">
                          {gift.garment === 'sticker' && stickerLeader
                            ? `Same number as your ${leaderLabel(stickerLeader)}.`
                            : 'Its own number, its own kid.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          addItem({
                            shirtId: gift.id,
                            shirtName: gift.name,
                            color: color.name,
                            size: gift.sizes[0],
                            continueMonthly: false,
                            price: gift.price,
                          })
                        }
                        className="flex-shrink-0 px-3 py-1.5 text-xs font-bold uppercase tracking-wider border border-[#0d0d0d] text-[#0d0d0d] hover:bg-[#0d0d0d] hover:text-white transition-colors cursor-pointer"
                        aria-label={`Add the ${pieceName(gift.id)} to your order`}
                      >
                        Add
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        {/* The sums scroll with the list, so on a phone the pieces and
            the two choices are not squeezed out by a tall footer. Only
            the checkout button stays pinned. */}
        {items.length > 0 && (
          <div className="border-t border-[#e8e0d4] pt-4 space-y-4">
            {/* Summary */}
            <div className="space-y-1">
              <div className="flex justify-between text-sm">
                <span className="text-[#777]">{itemCount} {allShirts ? 'shirt' : 'piece'}{itemCount !== 1 ? 's' : ''}</span>
                <span className="font-semibold text-[#0d0d0d]">${totalOneTime - pickedCount * CUSTOM_NUMBER_PREMIUM}</span>
              </div>
              {pickedCount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-[#777]">Picked number{pickedCount !== 1 ? 's' : ''}</span>
                  <span className="font-semibold text-[#0d0d0d]">${pickedCount * CUSTOM_NUMBER_PREMIUM}</span>
                </div>
              )}
              <div className="flex justify-between text-sm">
                <span className="text-[#777]">Shipping</span>
                <span className={`font-semibold ${shippingCost === 0 ? 'text-green-600' : 'text-[#0d0d0d]'}`}>
                  {shippingCost === 0 ? (isMonthlySponsor ? 'FREE for sponsors' : 'FREE') : `$${shippingCost}`}
                </span>
              </div>
              {/* A sponsor who is not signed in pays the flat price: the
                  site cannot know them until they do. New tab, so the
                  cart stays; CartContext rechecks when they come back. */}
              {shippingCost > 0 && !isSignedIn && (
                <p className="text-xs text-[#777]">
                  Already sponsoring?{' '}
                  <a href="/signin" target="_blank" rel="noopener" className="underline text-[#0d0d0d] hover:text-[#D4A843]">
                    Sign in
                  </a>{' '}
                  and shipping is free.
                </p>
              )}
              {promo?.applicable && (
                <div className="flex justify-between text-sm">
                  <span className="text-[#D4A843] font-semibold">
                    {promo.code.label} &middot; {promo.code.code}
                  </span>
                  <span className="font-semibold text-[#D4A843]">
                    &minus;${promo.oneTimeDiscountDollars.toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm pt-1 border-t border-[#e8e0d4]">
                <span className="font-semibold text-[#0d0d0d]">Today</span>
                <span className="font-semibold text-[#0d0d0d]">
                  ${totalWithShippingDiscounted.toFixed(2)}
                </span>
              </div>
              {monthlyCount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-[#D4A843]">
                    {monthlyCount} monthly sponsorship{monthlyCount !== 1 ? 's' : ''}
                  </span>
                  <span className="font-semibold text-[#D4A843]">+${totalMonthly}/mo</span>
                </div>
              )}
            </div>

            {monthlyCount > 0 && (
              <p className="text-xs text-[#999] leading-snug">
                ${totalOneTime.toFixed(2)} charged today. Monthly sponsorships ($25/mo each) start 30 days from now. Cancel anytime.
              </p>
            )}

            {/* Promo code area. If a code is set but can&rsquo;t apply
                (cart has monthly), surface the reason inline so the
                user can adjust their cart or clear the code. */}
            {promo?.applicable === false && (
              <div className="bg-[#fff4e0] border border-[#D4A843]/40 px-3 py-2 text-xs text-[#0d0d0d] leading-snug flex items-start gap-2">
                <span className="font-bold text-[#D4A843]">{promo.rawCode}:</span>
                <span className="flex-1">{promo.reason}</span>
                <button
                  type="button"
                  onClick={() => setPromoCode(null)}
                  className="text-[#888] hover:text-[#0d0d0d] underline shrink-0"
                  aria-label="Remove promo code"
                >
                  Remove
                </button>
              </div>
            )}

            {/* &ldquo;Have a code?&rdquo; fallback for users who didn&rsquo;t
                arrive via the /shirts?code=X magic URL. Hidden when a
                code is already applied or set; tap to expand the
                input inline. */}
            {!promo && !codeInputOpen && (
              <button
                type="button"
                onClick={() => setCodeInputOpen(true)}
                className="inline-flex items-center min-h-6 text-xs text-[#888] hover:text-[#0d0d0d] underline self-start"
              >
                Have a code?
              </button>
            )}
            {!promo && codeInputOpen && (
              <form
                onSubmit={e => {
                  e.preventDefault();
                  const v = codeInputValue.trim().toUpperCase();
                  // Only commit + collapse when the user actually typed
                  // something. Empty submit is a no-op; the input stays
                  // open so they can try again without re-tapping the
                  // &ldquo;Have a code?&rdquo; link.
                  if (!v) return;
                  setPromoCode(v);
                  setCodeInputValue('');
                  setCodeInputOpen(false);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={codeInputValue}
                  onChange={e => setCodeInputValue(e.target.value)}
                  placeholder="Enter code"
                  autoFocus
                  className="flex-1 border border-[#e8e0d4] bg-white px-3 py-2 text-sm text-[#0d0d0d] focus:outline-none focus:border-[#D4A843] uppercase"
                  maxLength={32}
                />
                <button
                  type="submit"
                  className="bg-[#0d0d0d] text-[#FFF8F0] font-bold uppercase tracking-wider text-xs px-4 py-2 hover:bg-[#333] transition-colors"
                >
                  Apply
                </button>
              </form>
            )}

            {/* Optional buyer name (2026-07-10). Soft-required — the
                placeholder invites but blank still checks out. Prevents
                buyers from silently becoming "Anonymous" in Kevin's
                admin panel just because they didn't bother filling
                Stripe's cardholder field. Not required for shipping,
                which Stripe collects separately. */}
            <div className="flex flex-col gap-1">
              <input
                type="text"
                value={buyerName}
                onChange={e => setBuyerName(e.target.value)}
                placeholder="What should we call you? (optional)"
                aria-label="What should we call you? Optional"
                autoComplete="name"
                maxLength={80}
                className="border border-[#e8e0d4] bg-white px-3 py-2 text-sm text-[#0d0d0d] focus:outline-none focus:border-[#D4A843]"
              />
            </div>

          </div>
        )}
        </div>

        {/* Footer */}
        {items.length > 0 && (
          <div className="border-t border-[#e8e0d4] px-6 py-4 space-y-3">
            {error && (
              <p className="text-sm text-red-600">{error}</p>
            )}

            <button
              onClick={handleCheckout}
              disabled={loading}
              className={`w-full py-4 font-bold uppercase tracking-wider text-sm transition-colors flex items-center justify-center gap-3 ${
                loading
                  ? 'bg-[#D4A843]/70 text-[#0d0d0d] cursor-wait'
                  : 'bg-[#D4A843] text-[#0d0d0d] hover:bg-[#c49a3a] cursor-pointer'
              }`}
            >
              <span>Checkout &middot; ${totalWithShippingDiscounted.toFixed(2)}</span>
              {loading && (
                <svg
                  aria-hidden="true"
                  className="animate-spin h-4 w-4 text-[#0d0d0d]"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                </svg>
              )}
            </button>

            <button
              onClick={() => setIsOpen(false)}
              className="w-full py-3 text-sm font-semibold text-[#0d0d0d] border border-[#e8e0d4] hover:border-[#D4A843] transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4">
                <path d="M12 4l-6 6 6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Keep shopping
            </button>

            <button
              onClick={clearCart}
              className="w-full text-center text-xs text-[#999] hover:text-[#555] transition-colors cursor-pointer py-1"
            >
              Clear cart
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/** Floating cart button — shows item count, opens the drawer. */
export function CartButton() {
  const { itemCount, setIsOpen } = useCart();

  if (itemCount === 0) return null;

  return (
    <button
      onClick={() => setIsOpen(true)}
      className="fixed bottom-6 right-6 z-30 bg-[#0d0d0d] text-white shadow-lg flex items-center gap-2.5 pl-5 pr-4 py-3.5 hover:bg-[#222] transition-colors cursor-pointer"
      aria-label={`Open cart (${itemCount} ${itemCount === 1 ? 'item' : 'items'})`}
    >
      <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5">
        <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4H6zM3 6h18M16 10a4 4 0 01-8 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-sm font-bold uppercase tracking-wider">{itemCount}</span>
    </button>
  );
}
