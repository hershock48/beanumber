/**
 * The shop counts, read for /admin/shop (2026-12-07).
 *
 * shop_events holds one row per step (src/lib/track.ts). This turns a
 * stretch of them into the few numbers Kevin steers by: of the people
 * who opened the shop, how many added a piece, how many reached
 * checkout, and what share of checkouts carried the $25 a month.
 *
 * No database import here, so the test suite can load it; the read
 * itself is in shop-funnel-query.ts.
 */
import type { ShopEvent } from '@/lib/track';

export interface EventCount {
  /** Rows. */
  times: number;
  /** Different browsers. */
  people: number;
  /** Rows where the $25 a month rode along. */
  withMonthly: number;
}

export type EventCounts = Partial<Record<ShopEvent, EventCount>>;

export interface FunnelLine {
  label: string;
  value: string;
  /** Share of the step before it, in plain words. */
  note?: string;
}

/** The buttons on the home page that lead to the shop, by the name track() sends. */
export const HOME_SPOTS: Record<string, string> = {
  'hero-button': 'Get a Shirt, top of the page',
  'hero-photo': 'Shirt photo, top of the page',
  'tile-tees': 'Shop tile: Tees',
  'tile-drop': 'Shop tile: Sweatshirts and long sleeves',
  'tile-gifts': 'Shop tile: Gifts',
  'tile-kids': 'Shop tile: Kids',
  monthly: 'The $25 a month section',
  'featured-kid': 'Under the featured kid',
  roster: 'Under the row of kids',
  'roster-empty': 'When no kids are shown',
  'final-button': 'Get a Shirt, bottom of the page',
  header: 'Shop button in the header',
};

export interface SpotCount {
  spot: string;
  people: number;
}

/** The home page lines /admin/shop prints for one stretch of days. Pure, so it is tested. */
export function homeLines(counts: EventCounts): FunnelLine[] {
  const of = (e: ShopEvent): EventCount => counts[e] ?? { times: 0, people: 0, withMonthly: 0 };
  const opened = of('home_view').people;
  const toShop = of('home_shop_click').people;
  const found = of('home_number_find').people;
  const pct = (part: number) => {
    const s = share(part, opened);
    return s ? `${s} of those who opened it` : undefined;
  };
  return [
    { label: 'Opened the home page', value: `${opened}` },
    { label: 'Went on to the shop', value: `${toShop}`, note: pct(toShop) },
    { label: 'Typed a number into Find', value: `${found}`, note: pct(found) },
  ];
}

/** The printable gift card (/gift/card): how many opened it and how many pressed Print. */
export function giftCardLines(counts: EventCounts): FunnelLine[] {
  const of = (e: ShopEvent): EventCount => counts[e] ?? { times: 0, people: 0, withMonthly: 0 };
  const opened = of('gift_card_view').people;
  const printed = of('gift_card_print').people;
  const s = share(printed, opened);
  return [
    { label: 'Opened the gift card', value: `${opened}` },
    { label: 'Pressed Print', value: `${printed}`, note: s ? `${s} of those who opened it` : undefined },
  ];
}

/** Which home page button sent people to the shop, busiest first, in plain names. */
export function spotLines(spots: SpotCount[]): FunnelLine[] {
  return [...spots]
    .sort((a, b) => b.people - a.people)
    .map(s => ({ label: HOME_SPOTS[s.spot] ?? s.spot, value: `${s.people}` }));
}

function share(part: number, whole: number): string | undefined {
  if (whole <= 0) return undefined;
  return `${Math.round((part / whole) * 100)}%`;
}

/** The lines /admin/shop prints for one stretch of days. Pure, so it is tested. */
export function funnelLines(counts: EventCounts): FunnelLine[] {
  const of = (e: ShopEvent): EventCount => counts[e] ?? { times: 0, people: 0, withMonthly: 0 };
  const opened = of('shop_view').people;
  const added = of('add_to_cart').people;
  const checkout = of('checkout_start');
  const bought = of('purchase');
  const offered = of('stay_offer_view').people;
  const tapped = of('stay_offer_click').people;
  const pct = (part: number, whole: number, what: string) => {
    const s = share(part, whole);
    return s ? `${s} of ${what}` : undefined;
  };
  return [
    { label: 'Opened the shop', value: `${opened}` },
    { label: 'Added a piece', value: `${added}`, note: pct(added, opened, 'those who opened it') },
    { label: 'Started checkout', value: `${checkout.people}`, note: pct(checkout.people, added, 'those who added a piece') },
    {
      label: 'Checkouts with the $25 a month',
      value: `${checkout.withMonthly} of ${checkout.times}`,
      note: share(checkout.withMonthly, checkout.times),
    },
    { label: 'Bought', value: `${bought.people}`, note: pct(bought.people, checkout.people, 'those who started checkout') },
    {
      label: 'Bought with the $25 a month',
      value: `${bought.withMonthly} of ${bought.times}`,
      note: share(bought.withMonthly, bought.times),
    },
    { label: 'Saw the monthly offer after buying', value: `${offered}` },
    { label: 'Said yes to it', value: `${tapped}`, note: pct(tapped, offered, 'those who saw it') },
  ];
}
