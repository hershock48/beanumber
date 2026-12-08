/**
 * Shop and home page counts (2026-12-07; home page 2026-12-08). The site had no visitor tracking, so
 * nobody could say what share of buyers pick the $25 a month or where
 * they leave. This sends one small row per step to /api/track, which
 * writes it to shop_events (drizzle/0024_shop_events.sql).
 *
 * No personal data: an event name, the piece, whether the monthly was
 * chosen, and a random id kept in this browser so two steps by the same
 * visitor can be joined. No email, no name, no IP, no cookie.
 *
 * Never throws and never waits: a failed count must not slow or break a
 * sale. sendBeacon also survives the jump to Stripe.
 */

export const SHOP_EVENTS = [
  'shop_view',
  'add_to_cart',
  'cart_choice',
  'checkout_start',
  'purchase',
  'stay_offer_view',
  'stay_offer_click',
  // The home page (2026-12-08): a visit, a tap through to the shop,
  // and a number typed into the Find box.
  'home_view',
  'home_shop_click',
  'home_number_find',
  // The printable gift card at /gift/card (2026-12-08): opened, and
  // the Print button pressed.
  'gift_card_view',
  'gift_card_print',
] as const;
export type ShopEvent = (typeof SHOP_EVENTS)[number];

export interface ShopEventData {
  /** Product id from src/lib/products.ts. */
  productId?: string;
  /** Whether the $25 a month rides with this step. */
  monthly?: boolean;
  /** How many pieces are in the cart at this step. */
  count?: number;
  /**
   * Which button on the home page was tapped (HOME_SPOTS in
   * shop-funnel.ts). Stored in the product_id column, which a home
   * page step has no other use for, so no new column is needed.
   */
  spot?: string;
}

const VISITOR_KEY = 'ban_visitor';

function visitorId(): string {
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = Math.random().toString(36).slice(2) + Date.now().toString(36);
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

export function track(event: ShopEvent, data: ShopEventData = {}): void {
  if (typeof window === 'undefined') return;
  try {
    const { spot, ...rest } = data;
    const body = JSON.stringify({
      event,
      ...rest,
      ...(spot ? { productId: spot } : {}),
      visitor: visitorId(),
      path: window.location.pathname,
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }));
      return;
    }
    void fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    // Counting is never worth a broken page.
  }
}
