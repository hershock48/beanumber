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
