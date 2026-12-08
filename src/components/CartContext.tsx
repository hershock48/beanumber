'use client';

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from 'react';
import {
  canApplyPromoToCart,
  discountedAmountCents,
  type PromoCode,
} from '@/lib/promo-codes';
import { isFreeShippingWindowActive } from '@/lib/free-shipping-window';
import { shippingDollarsFor } from '@/lib/shipping';
import { cartLeaders, settleCart } from '@/lib/shared-numbers';
import { CUSTOM_NUMBER_PREMIUM } from '@/lib/custom-numbers';
import { track } from '@/lib/track';

/** The monthly sponsorship is $25 whatever the piece cost. */
const MONTHLY_PRICE = 25;

export type CartItem = {
  id: string;           // unique key (generated on add)
  shirtId: string;      // design id (e.g. 'flagship')
  shirtName: string;    // display name (e.g. 'The Flagship')
  color: string;
  size: string;
  continueMonthly: boolean;
  price: number;        // the piece's catalog price
  /** A number the buyer picked (src/lib/custom-numbers.ts). Needs continueMonthly. */
  customNumber?: number;
};

/**
 * Computed promo result for the UI. `applicable: true` means the
 * code is valid AND the current cart can use it (right shape, not
 * expired). `applicable: false` means the code is set but can&rsquo;t
 * apply right now — usually because the cart has monthly opt-ins
 * and the code is shirt-only. The `reason` carries the inline
 * message for the pill/banner.
 */
export type PromoState =
  | { applicable: true; code: PromoCode; oneTimeDiscountDollars: number }
  | { applicable: false; rawCode: string; reason: string }
  | null;

type CartContextType = {
  items: CartItem[];
  addItem: (item: Omit<CartItem, 'id'>) => void;
  removeItem: (id: string) => void;
  toggleMonthly: (id: string) => void;
  /** Set or clear a line's picked number. */
  setCustomNumber: (id: string, n: number | null) => void;
  clearCart: () => void;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  totalOneTime: number;          // pre-discount one-time total
  totalMonthly: number;
  shippingCost: number;
  /** Signed in and already paying a monthly sponsorship: ships free. */
  isMonthlySponsor: boolean;
  /** Signed in at all (a sponsor who is not signed in sees the flat price). */
  isSignedIn: boolean;
  totalWithShipping: number;     // one-time + shipping, pre-discount (kept for back-compat)
  totalOneTimeDiscounted: number; // post-discount one-time total
  totalWithShippingDiscounted: number; // post-discount + shipping
  itemCount: number;
  refCode: string | null;
  setRefCode: (code: string | null) => void;
  /** Raw code string entered by the user, before validation. */
  promoCodeRaw: string | null;
  setPromoCode: (code: string | null) => void;
  /** Computed validation + applicability result for the UI. */
  promo: PromoState;
};

const CartContext = createContext<CartContextType | null>(null);

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}

let nextId = 1;

const PROMO_STORAGE_KEY = 'ban_cart_promo_code';

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [refCode, setRefCode] = useState<string | null>(null);
  const [promoCodeRaw, setPromoCodeRawState] = useState<string | null>(null);
  const [isMonthlySponsor, setIsMonthlySponsor] = useState(false);
  const [isSignedIn, setIsSignedIn] = useState(false);

  // Sponsors ship free. The session cookie is httpOnly, so ask the
  // server on page load, and again each time the tab comes back into
  // view: a sponsor who signs in from the emailed link in another tab
  // comes back to free shipping with the cart still here. A failed
  // check leaves the flat price showing, which is also what checkout
  // would charge.
  useEffect(() => {
    let cancelled = false;
    const check = () => {
      fetch('/api/session/status', { credentials: 'same-origin' })
        .then(r => (r.ok ? r.json() : null))
        .then((d: { signedIn?: boolean; monthlySponsor?: boolean } | null) => {
          if (cancelled || !d) return;
          setIsSignedIn(Boolean(d.signedIn));
          setIsMonthlySponsor(Boolean(d.monthlySponsor));
        })
        .catch(() => {});
    };
    check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Rehydrate promo code from sessionStorage on mount so navigation
  // (shirts page → kid page → back) doesn&rsquo;t drop the code the user
  // arrived with via /shirts?code=WIN10. sessionStorage (not local)
  // because the code dies with the tab session — codes are not
  // meant to be permanent loyalty tags.
  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(PROMO_STORAGE_KEY);
      if (stored && stored.trim().length > 0) {
        setPromoCodeRawState(stored.trim().toUpperCase());
      }
    } catch {
      // sessionStorage can throw in private-mode iframes; safe to ignore.
    }
  }, []);

  const setPromoCode = useCallback((code: string | null) => {
    const normalized =
      code && typeof code === 'string'
        ? code.trim().toUpperCase()
        : null;
    setPromoCodeRawState(normalized);
    try {
      if (normalized) {
        window.sessionStorage.setItem(PROMO_STORAGE_KEY, normalized);
      } else {
        window.sessionStorage.removeItem(PROMO_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, []);

  const addItem = useCallback((item: Omit<CartItem, 'id'>) => {
    // settleCart, here and below: a sticker bought with another piece
    // carries that piece's number, so the $25 a month and a picked
    // number live on that piece (src/lib/shared-numbers.ts).
    setItems(prev => settleCart([...prev, { ...item, id: `cart-${nextId++}` }]));
    setIsOpen(true);
    track('add_to_cart', { productId: item.shirtId, monthly: item.continueMonthly });
  }, []);

  const removeItem = useCallback((id: string) => {
    setItems(prev => {
      const gone = prev.find(i => i.id === id);
      const rest = settleCart(prev.filter(i => i.id !== id));
      // The buyer chose to stay. Taking out the piece that carried the
      // $25 a month does not undo that choice: the next piece that can
      // carry it does. A picked number leaves with its piece.
      if (!gone?.continueMonthly || rest.some(i => i.continueMonthly)) return rest;
      const leaders = cartLeaders(rest);
      const at = rest.findIndex((_, n) => leaders[n] == null);
      if (at < 0) return rest;
      return settleCart(rest.map((i, n) => (n === at ? { ...i, continueMonthly: true } : i)));
    });
  }, []);

  const toggleMonthly = useCallback((id: string) => {
    setItems(prev =>
      // A picked number comes with the $25 a month: turning it off lets the number go.
      settleCart(
        prev.map(i =>
          i.id === id
            ? { ...i, continueMonthly: !i.continueMonthly, ...(i.continueMonthly ? { customNumber: undefined } : {}) }
            : i
        )
      )
    );
  }, []);

  const setCustomNumber = useCallback((id: string, n: number | null) => {
    setItems(prev => settleCart(prev.map(i => (i.id === id ? { ...i, customNumber: n ?? undefined } : i))));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
    setIsOpen(false);
  }, []);

  // Pieces, then picked numbers: the promo only ever comes off the pieces.
  const piecesOneTime = items.reduce((sum, i) => sum + i.price, 0);
  const numbersOneTime = items.filter(i => i.customNumber != null).length * CUSTOM_NUMBER_PREMIUM;
  const totalOneTime = piecesOneTime + numbersOneTime;
  const totalMonthly = items.filter(i => i.continueMonthly).length * MONTHLY_PRICE;
  const itemCount = items.length;
  const hasMonthly = items.some(i => i.continueMonthly);
  // Same rule the checkout charges (src/lib/shipping.ts). The
  // FREE_SHIPPING_UNTIL window must be exposed via NEXT_PUBLIC_* to
  // reach this client-side check.
  const shippingCost = shippingDollarsFor({
    itemCount,
    startsSponsorship: hasMonthly,
    isMonthlySponsor,
    freeWindow: isFreeShippingWindowActive(),
  });
  const totalWithShipping = totalOneTime + shippingCost;

  // Compute promo applicability against the current cart shape. Re-
  // runs whenever the cart shape or the raw code changes.
  let promo: PromoState = null;
  if (promoCodeRaw) {
    const result = canApplyPromoToCart(promoCodeRaw, { hasMonthly });
    if (result.ok) {
      // Discount only the one-time portion of the cart. Per-cent off
      // calculated in cents on the line-item subtotal to stay in
      // sync with the server-side checkout pricing.
      const subtotalCents = piecesOneTime * 100;
      const discountedCents = discountedAmountCents(
        subtotalCents,
        result.code.percentOff
      );
      const discountDollars = (subtotalCents - discountedCents) / 100;
      promo = {
        applicable: true,
        code: result.code,
        oneTimeDiscountDollars: discountDollars,
      };
    } else {
      promo = {
        applicable: false,
        rawCode: promoCodeRaw,
        reason: result.reason,
      };
    }
  }

  const totalOneTimeDiscounted =
    promo?.applicable ? totalOneTime - promo.oneTimeDiscountDollars : totalOneTime;
  const totalWithShippingDiscounted = totalOneTimeDiscounted + shippingCost;

  return (
    <CartContext.Provider
      value={{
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
        totalOneTimeDiscounted,
        totalWithShippingDiscounted,
        itemCount,
        refCode,
        setRefCode,
        promoCodeRaw,
        setPromoCode,
        promo,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}
