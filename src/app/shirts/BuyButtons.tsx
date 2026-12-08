'use client';

/**
 * The buy buttons every card on /shirts shares, and the shipping line
 * under each price (2026-12-07).
 *
 * Why the buttons carry today's price: shipping is $8 unless the order
 * starts the $25 a month (src/lib/shipping.ts), so "Shirt only" costs
 * more today than "Shirt + Stay". The buyer used to learn that in the
 * cart. Now each button says what it charges today.
 *
 * Small gifts lead with one "Add to order" button; the cart makes the
 * monthly offer for them (src/components/CartDrawer.tsx).
 */

import { useSyncExternalStore } from 'react';
import { useCart } from '@/components/CartContext';
import { isFreeShippingWindowActive } from '@/lib/free-shipping-window';
import { SHIPPING_DOLLARS } from '@/lib/shipping';

const never = () => () => {};
const windowOn = () => isFreeShippingWindowActive();
const windowOff = () => false;

/** What the next piece added would do to shipping, from the cart as it stands. */
export function useShopShipping() {
  const { items, isMonthlySponsor } = useCart();
  // Read in the browser only: the page is built ahead of time, and a
  // window that ended since the build would not match what the server sent.
  const freeWindow = useSyncExternalStore(never, windowOn, windowOff);
  const alwaysFree = isMonthlySponsor || freeWindow;
  const cartHasStay = items.some(i => i.continueMonthly);
  return {
    isMonthlySponsor,
    /** Shipping is free whatever the buyer picks. */
    alwaysFree,
    /** Shipping is free already, by the buyer or by a piece in the cart. */
    freeNow: alwaysFree || cartHasStay,
    /** What a piece bought without the monthly adds in shipping. */
    onlyAdds: alwaysFree || cartHasStay || items.length > 0 ? 0 : SHIPPING_DOLLARS,
  };
}

/** One line under the price, so shipping is never a surprise in the cart. */
export function ShippingNote() {
  const { isMonthlySponsor, alwaysFree } = useShopShipping();
  return (
    <p className="text-xs text-[#777] mb-4">
      {isMonthlySponsor
        ? 'Free shipping for sponsors.'
        : alwaysFree
          ? 'Free shipping.'
          : `$${SHIPPING_DOLLARS} shipping per order. Free with Stay.`}
    </p>
  );
}

const CHECK = (
  <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4" aria-hidden>
    <path d="M5 10l3.5 3.5L15 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function BuyButtons({
  label,
  price,
  onAdd,
  justAdded,
  addOnly = false,
  explain = true,
}: {
  /** What the buttons call the piece: "Shirt", "Hoodie". */
  label: string;
  price: number;
  onAdd: (continueMonthly: boolean) => void;
  justAdded: boolean;
  /** Small gifts: one Add button, the cart offers the monthly. */
  addOnly?: boolean;
  /** Say what Stay is under the buttons (off where a box above already does). */
  explain?: boolean;
}) {
  const { freeNow, onlyAdds } = useShopShipping();
  const added = (
    <span className="text-sm flex items-center gap-2">
      Added
      {CHECK}
    </span>
  );

  if (addOnly) {
    return (
      <button
        type="button"
        onClick={() => onAdd(false)}
        className={`w-full sm:w-auto sm:min-w-64 px-6 py-4 font-bold text-sm uppercase tracking-wider transition-colors inline-flex items-center justify-center cursor-pointer ${
          justAdded ? 'bg-[#2a7a2a] text-white' : 'bg-[#D4A843] text-[#0d0d0d] hover:bg-[#c49a3a]'
        }`}
      >
        {justAdded ? added : `Add to order · $${price}`}
      </button>
    );
  }

  return (
    <>
      <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 mb-3">
        <button
          type="button"
          onClick={() => onAdd(true)}
          aria-label={`Add the ${label.toLowerCase()} and start the $25 a month`}
          className={`flex-1 sm:flex-[2] px-5 py-4 font-bold uppercase tracking-wider text-balance transition-colors inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            justAdded ? 'bg-[#2a7a2a] text-white' : 'bg-[#D4A843] text-[#0d0d0d] hover:bg-[#c49a3a]'
          }`}
        >
          {justAdded ? (
            added
          ) : (
            <>
              <span className="text-sm">{label} + Stay</span>
              <span className="text-[11px] font-semibold normal-case tracking-normal opacity-80">
                {freeNow ? `$${price} today, then $25/mo` : `$${price} today, free shipping. Then $25/mo.`}
              </span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={() => onAdd(false)}
          aria-label={`Add the ${label.toLowerCase()} only, one-time purchase`}
          className={`flex-1 px-5 py-4 font-bold uppercase tracking-wider text-balance transition-colors inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
            justAdded ? 'bg-[#2a7a2a] text-white border-[#2a7a2a]' : 'bg-white text-[#0d0d0d] border-[#0d0d0d] hover:bg-[#FFF8F0]'
          }`}
        >
          {justAdded ? (
            added
          ) : (
            <>
              <span className="text-sm">{label} only</span>
              <span className="text-[11px] font-semibold normal-case tracking-normal opacity-70">
                {onlyAdds > 0 ? `$${price + onlyAdds} with shipping` : `$${price} once`}
              </span>
            </>
          )}
        </button>
      </div>
      <p className="text-xs text-[#999] leading-snug">
        {explain
          ? 'Stay is $25 a month to stay in your Kid’s life. It starts 30 days from now. Cancel anytime.'
          : 'The $25 a month starts 30 days from now. Cancel anytime.'}
      </p>
    </>
  );
}
