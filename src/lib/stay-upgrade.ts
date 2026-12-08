/**
 * The $25 a month, added after the order is paid.
 *
 * Someone who checked out without it gets one more ask on the
 * confirmation page (/shirts/success): "Stay in their life." Saying yes
 * opens a second Stripe checkout for the monthly alone, on the customer
 * Stripe already made for the order, with the first charge 30 days out
 * like the cart's own monthly.
 *
 * Everything here is a decision with no database and no Stripe in it:
 * who may be asked, which subscription counts as "already added", which
 * rows of the order get marked, and what happens to the follow-up
 * emails. The route (/api/shirts/add-stay), the status read
 * (/api/shirts/order-status) and the Stripe webhook do the I/O.
 */

import { getProduct, numberPlaceOf } from './products';
import { itemsJsonFromMetadata } from './items-meta';
import { numberLeaders, numbersInOrder } from './shared-numbers';
import { MONTHLY_NOTE, notesSayMonthly } from './printful/orders-copy';
import { pieceName } from './printful/shipped-email';
import type { OrderSummary } from './stay-upgrade-copy';

/** metadata.order_type on the second checkout and on its subscription. */
export const STAY_UPGRADE_ORDER_TYPE = 'stay_upgrade';
/** metadata key, on both, naming the paid order this monthly belongs to. */
export const STAY_UPGRADE_SESSION_KEY = 'referring_shirt_session_id';
/** How long after paying the ask stays open. */
export const STAY_UPGRADE_WINDOW_DAYS = 45;
export const STAY_MONTHLY_DOLLARS = 25;
export const STAY_TRIAL_DAYS = 30;

// ── What is in the order ────────────────────────────────────────────────────

export interface OrderPieceLine {
  productId: string | null;
  /** Where it is made, the way the webhook decides it for the fulfillment row. */
  source: 'inhouse' | 'printful';
  /** The $25 a month was chosen on this piece at checkout. */
  monthly: boolean;
  color: string;
  size: string;
}

/**
 * The pieces of a paid order, read from the checkout session's
 * metadata the same way the Stripe webhook reads it: a cart carries
 * items_json, a booth sale is handed over in person, and an unknown
 * product id is a hand-pressed tee. Older single-shirt sessions
 * ('shirt', 'shirt_plus_monthly') are one hand-pressed shirt. Returns
 * [] when the cart cannot be read.
 */
export function orderPiecesFromMetadata(metadata: Record<string, string> | null | undefined): OrderPieceLine[] {
  const orderType = metadata?.order_type;
  if (orderType === 'shirt' || orderType === 'shirt_plus_monthly') {
    return [{
      productId: null,
      source: 'inhouse',
      monthly: orderType === 'shirt_plus_monthly',
      color: metadata?.shirt_color || '',
      size: metadata?.shirt_size || '',
    }];
  }
  if (orderType !== 'cart') return [];
  let items: unknown;
  try {
    items = JSON.parse(itemsJsonFromMetadata(metadata));
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  const inPerson = metadata?.sold_in_person === 'true';
  return items.map((raw): OrderPieceLine => {
    const item = (raw ?? {}) as { s?: unknown; c?: unknown; z?: unknown; m?: unknown };
    const productId = typeof item.s === 'string' ? item.s : null;
    const product = productId ? getProduct(productId) : null;
    return {
      productId,
      source: inPerson ? 'inhouse' : (product?.fulfillment ?? 'inhouse'),
      monthly: item.m === 1,
      color: typeof item.c === 'string' ? item.c : '',
      size: typeof item.z === 'string' ? item.z : '',
    };
  });
}

/** What the confirmation page needs to know to pick its words (stay-upgrade-copy.ts). */
export function orderSummary(pieces: OrderPieceLine[]): OrderSummary {
  if (pieces.length === 0) {
    return { count: 1, numbers: 1, piece: null, where: null, made: 'unknown', handCount: 0 };
  }
  const names = new Set(pieces.map(p => pieceName(p.productId)));
  const places = new Set(pieces.map(p => numberPlaceOf(p.productId ? getProduct(p.productId) : null)));
  const handCount = pieces.filter(p => p.source !== 'printful').length;
  return {
    count: pieces.length,
    numbers: numbersInOrder(pieces.map(p => ({ productId: p.productId, printful: p.source === 'printful' }))),
    piece: names.size === 1 ? [...names][0] : null,
    where: places.size === 1 ? [...places][0] : null,
    made: handCount === 0 ? 'printful' : handCount === pieces.length ? 'hand' : 'mixed',
    handCount,
  };
}

/** The small "what you ordered" line: the piece, its color and size, or "3 pieces". */
export function orderLine(pieces: OrderPieceLine[]): { name: string; color: string; size: string } | null {
  if (pieces.length === 0) return null;
  if (pieces.length > 1) return { name: `${pieces.length} pieces`, color: '', size: '' };
  const p = pieces[0];
  const name = (p.productId ? getProduct(p.productId)?.name : null) || 'Be A Number shirt';
  return {
    name,
    // A tee's name is its color ("Onyx"), so the color is not said twice.
    color: p.color && p.color.toLowerCase() !== name.toLowerCase() ? p.color : '',
    size: p.size === 'One size' ? '' : p.size,
  };
}

// ── Who may be asked ────────────────────────────────────────────────────────

/** The facts of the paid order's checkout session, as Stripe reports them. */
export interface StaySessionFacts {
  paymentStatus: string | null | undefined;
  mode: string | null | undefined;
  orderType: string | null | undefined;
  customerId: string | null | undefined;
  /** session.created, in seconds. */
  createdUnix: number | null | undefined;
  /** metadata.monthly_count. */
  monthlyCount: number;
}

export type StayRefusal =
  | 'not_paid'
  | 'has_monthly'
  | 'wrong_order'
  | 'no_customer'
  | 'too_old';

/**
 * Why this order cannot take the $25 a month afterwards, or null when
 * it can. Only the shop's cart counts: a paid, one-time checkout with a
 * Stripe customer on it, inside the window. (No other order type is
 * created by the shop today; the single-shirt types are history.)
 */
export function stayUpgradeRefusal(s: StaySessionFacts, nowMs: number): StayRefusal | null {
  if (s.orderType !== 'cart') return 'wrong_order';
  if (s.paymentStatus !== 'paid') return 'not_paid';
  if (s.mode !== 'payment' || s.monthlyCount > 0) return 'has_monthly';
  if (!s.customerId) return 'no_customer';
  const created = (s.createdUnix ?? 0) * 1000;
  if (!created || nowMs - created > STAY_UPGRADE_WINDOW_DAYS * 86400000) return 'too_old';
  return null;
}

/** A subscription that is still running. A trial counts, and so does one whose last charge failed. */
export function isLiveSubscription(status: string | null | undefined): boolean {
  return status === 'active' || status === 'trialing' || status === 'past_due';
}

export interface SubscriptionFacts {
  status: string | null | undefined;
  metadata: Record<string, string> | null | undefined;
}

/** True when this subscription is the $25 a month added to that paid order, and it is still running. */
export function isStayUpgradeFor(sub: SubscriptionFacts, shirtSessionId: string): boolean {
  return (
    !!shirtSessionId &&
    isLiveSubscription(sub.status) &&
    sub.metadata?.order_type === STAY_UPGRADE_ORDER_TYPE &&
    sub.metadata?.[STAY_UPGRADE_SESSION_KEY] === shirtSessionId
  );
}

export function hasStayUpgrade(subs: SubscriptionFacts[], shirtSessionId: string): boolean {
  return subs.some(s => isStayUpgradeFor(s, shirtSessionId));
}

/**
 * Whether the confirmation page shows the ask. Not when the order
 * already carries the monthly, not when it was added since, and not to
 * someone whose email already pays a monthly sponsorship. `activeSponsor`
 * is null when that lookup failed: then the ask shows, because the
 * route checks Stripe again before it opens a checkout.
 */
export function showStayOffer(opts: {
  refusal: StayRefusal | null;
  stayAdded: boolean;
  activeSponsor: boolean | null;
}): boolean {
  return opts.refusal === null && !opts.stayAdded && opts.activeSponsor !== true;
}

// ── Marking the order's rows ────────────────────────────────────────────────

/** First line of a hand-pressed cart row's notes, without and with the monthly. */
export const HAND_NOTE = 'Cart item — match pending shipment';
export const HAND_NOTE_MONTHLY = 'Cart item with monthly opt-in — match pending shipment';
const PRINTFUL_NOTE = 'Printful dropship';

/**
 * A row's notes as they would read had the $25 a month been chosen at
 * checkout. Only the first line changes: the gift note and a picked
 * number ride below it. Printful rows take the MONTHLY_NOTE marker in
 * the place the cart puts it; hand-pressed rows take the "monthly
 * opt-in" wording. Notes that already say it come back unchanged.
 */
export function withMonthlyNote(notes: string | null | undefined, source: string | null | undefined): string {
  const text = String(notes ?? '');
  const cut = text.indexOf('\n');
  const first = cut < 0 ? text : text.slice(0, cut);
  const rest = cut < 0 ? '' : text.slice(cut);
  if (source === 'printful') {
    if (notesSayMonthly(first)) return text;
    const at = first.indexOf(PRINTFUL_NOTE);
    if (at < 0) return `${first}${first ? ' ' : ''}${MONTHLY_NOTE}${rest}`;
    const end = at + PRINTFUL_NOTE.length;
    return `${first.slice(0, end)} ${MONTHLY_NOTE}${first.slice(end)}${rest}`;
  }
  if (first.includes('monthly opt-in')) return text;
  if (first.includes(HAND_NOTE)) return `${first.replace(HAND_NOTE, HAND_NOTE_MONTHLY)}${rest}`;
  return `${first}${first ? ' ' : ''}(monthly opt-in added after checkout)${rest}`;
}

export interface StayRow {
  id: string;
  /** Cart position, set by the webhook when the row was made. */
  itemIndex: number | null;
  productId: string | null;
  /** fulfillments.fulfillment_source. */
  source: string | null;
  notes: string | null;
}

/**
 * The rows to rewrite when the $25 a month is added to a paid order,
 * each with its new notes.
 *
 * The upgrade is one sponsorship, so it goes on one number: the first
 * piece in the cart that has a number of its own. A sticker that
 * carries that piece's number (src/lib/shared-numbers.ts) is marked
 * too, the way the cart marks it, so its shipped email thanks a
 * sponsor instead of asking for one. Other pieces keep their own
 * numbers and stay as they were. Rows already marked are left out, so
 * a second run changes nothing.
 */
export function stayUpgradeNoteUpdates(rows: StayRow[]): Array<{ id: string; notes: string }> {
  const ordered = [...rows].sort((a, b) => (a.itemIndex ?? 0) - (b.itemIndex ?? 0));
  const leaders = numberLeaders(ordered.map(r => ({ productId: r.productId, printful: r.source === 'printful' })));
  const carrier = leaders.findIndex(l => l == null);
  if (carrier < 0) return [];
  const out: Array<{ id: string; notes: string }> = [];
  ordered.forEach((row, i) => {
    if (i !== carrier && leaders[i] !== carrier) return;
    const notes = withMonthlyNote(row.notes, row.source);
    if (notes !== String(row.notes ?? '')) out.push({ id: row.id, notes });
  });
  return out;
}

// ── The follow-up emails ────────────────────────────────────────────────────

export interface DripState {
  pipeline: string | null | undefined;
  stage: number | null | undefined;
  /** 'YYYY-MM-DD', as the donors table keeps it. */
  nextSend: string | null | undefined;
}

/**
 * Where the buyer's follow-up emails go once they add the monthly: the
 * same series a cart monthly buyer gets ('shirt_sponsor'), never the
 * kid-page sponsor one.
 *
 * A buyer still in the shirt-only series moves across where they are:
 * both series send four emails and the first two are the same job
 * (did it arrive, enter your number), so the stage and the date carry
 * over and nothing is sent twice. What changes is the back half, which
 * stops asking them to sponsor. Someone already in a sponsor series is
 * left alone (null). Anyone else starts the series the way the cart
 * starts it: stage 0, ten days out.
 */
export function stayUpgradeDrip(current: DripState, todayIso: string): { pipeline: 'shirt_sponsor'; stage: number; nextSend: string } | null {
  const pipeline = current.pipeline || '';
  if (pipeline === 'shirt_sponsor' || pipeline === 'sponsor_onboard') return null;
  const inTenDays = addDaysIso(todayIso, 10);
  if (pipeline === 'shirt_nurture' || pipeline === 'shirt_nurture_inperson') {
    return {
      pipeline: 'shirt_sponsor',
      stage: Math.max(0, current.stage ?? 0),
      nextSend: current.nextSend || inTenDays,
    };
  }
  return { pipeline: 'shirt_sponsor', stage: 0, nextSend: inTenDays };
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
