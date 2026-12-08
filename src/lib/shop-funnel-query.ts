/** Reads shop_events for /admin/shop. The sums are in shop-funnel.ts. */
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { shopEvents } from '@/lib/db/schema';
import type { ShopEvent } from '@/lib/track';
import type { EventCounts, SpotCount } from '@/lib/shop-funnel';

/** Counts per step since a date. Throws when the table is not there yet. */
export async function shopCountsSince(since: Date): Promise<EventCounts> {
  const rows = await db
    .select({
      event: shopEvents.event,
      times: sql<number>`count(*)::int`,
      people: sql<number>`count(distinct ${shopEvents.visitor})::int`,
      withMonthly: sql<number>`(count(*) filter (where ${shopEvents.monthly}))::int`,
    })
    .from(shopEvents)
    .where(gte(shopEvents.createdAt, since))
    .groupBy(shopEvents.event);
  const out: EventCounts = {};
  for (const r of rows) out[r.event as ShopEvent] = { times: r.times, people: r.people, withMonthly: r.withMonthly };
  return out;
}

/** Which home page button sent people to the shop. A home page step keeps its button in product_id. */
export async function homeSpotsSince(since: Date): Promise<SpotCount[]> {
  const rows = await db
    .select({
      spot: shopEvents.productId,
      people: sql<number>`count(distinct ${shopEvents.visitor})::int`,
    })
    .from(shopEvents)
    .where(and(eq(shopEvents.event, 'home_shop_click'), gte(shopEvents.createdAt, since)))
    .groupBy(shopEvents.productId);
  return rows.filter(r => r.spot).map(r => ({ spot: r.spot as string, people: r.people }));
}
