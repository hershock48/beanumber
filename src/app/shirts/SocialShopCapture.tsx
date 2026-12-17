'use client';

/**
 * Where a shopper from the Facebook or Instagram shop lands to pay:
 * /shirts?products=hoodie_navy_l:1,mug_white_11-oz:2&coupon=CODE
 * (src/lib/social-catalog.ts). Puts those pieces in the cart and opens
 * it. The $25 a month is left off: they picked a piece, and the cart
 * asks about the rest.
 *
 * The address keeps its list, so a refresh brings the cart back (the
 * cart itself only lives as long as the page).
 *
 * When something in the link is not for sale or will not fit, the cart
 * stays shut and a bar says so first, with a button to open it.
 */

import { useEffect, useRef, useState } from 'react';
import { useCart } from '@/components/CartContext';
import { MAX_CART_ITEMS } from '@/lib/gift-ideas';
import { cartFromCheckoutLink } from '@/lib/social-catalog';

export function SocialShopCapture() {
  const { addItem, setIsOpen, setPromoCode, itemCount } = useCart();
  const [notice, setNotice] = useState<string | null>(null);
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    const params = new URLSearchParams(window.location.search);
    const products = params.get('products');
    if (!products) return;
    done.current = true;

    const { picks, missing, trimmed } = cartFromCheckoutLink(products);
    for (const { product, color, size } of picks) {
      addItem({
        shirtId: product.id,
        shirtName: product.name,
        color: color.name,
        size,
        continueMonthly: false,
        price: product.price,
      });
    }
    const coupon = params.get('coupon');
    if (coupon) setPromoCode(coupon);

    if (!missing && !trimmed) return;
    setIsOpen(false);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address bar only exists in the browser
    setNotice(
      picks.length === 0
        ? 'What you picked is no longer for sale. Everything we sell is on this page.'
        : [
            missing ? 'Something you picked is no longer for sale.' : null,
            trimmed ? `One order holds ${MAX_CART_ITEMS} pieces.` : null,
            'The rest is in your cart.',
          ]
            .filter(Boolean)
            .join(' ')
    );
  }, [addItem, setIsOpen, setPromoCode]);

  if (!notice) return null;
  return (
    <div className="bg-[#fff4e0] border-y border-[#D4A843]/30 text-[#0d0d0d] px-5 py-3 text-sm" role="status">
      <div className="max-w-3xl mx-auto flex items-center justify-center gap-x-4 gap-y-2 flex-wrap text-center">
        <span>{notice}</span>
        {itemCount > 0 && (
          <button type="button" onClick={() => setIsOpen(true)} className="min-h-11 font-semibold underline underline-offset-4 cursor-pointer">
            Open my cart
          </button>
        )}
      </div>
    </div>
  );
}
