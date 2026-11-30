/**
 * How much the Christmas fund has raised so far, for the progress bar
 * on the card and on /christmas.
 *
 * Sums succeeded donations whose source is "Christmas {year}" (the
 * webhook writes exactly that). Refunded gifts drop out because the
 * refund mirror flips their payment_status. Cached for a minute per
 * serverless instance: the card renders on every kid page, and a bar
 * that is a minute behind is fine.
 */
import { and, eq, sql } from 'drizzle-orm';
import { db } from './db/client';
import { donations } from './db/schema';
import { CHRISTMAS } from './christmas';

let cache: { at: number; raised: number } | null = null;
const TTL_MS = 60_000;

// `fresh` skips the cache; the webhook uses it to word a receipt by the
// total as of this gift.
export async function christmasRaised(opts?: { fresh?: boolean }): Promise<number> {
  if (!opts?.fresh && cache && Date.now() - cache.at < TTL_MS) return cache.raised;
  try {
    const rows = await db
      .select({ total: sql<string>`coalesce(sum(${donations.donationAmount}), 0)` })
      .from(donations)
      .where(
        and(
          eq(donations.donationSource, `Christmas ${CHRISTMAS.year}`),
          eq(donations.paymentStatus, 'Succeeded')
        )
      );
    const raised = Math.round(Number(rows[0]?.total ?? 0));
    cache = { at: Date.now(), raised };
    return raised;
  } catch (err) {
    // The bar is decoration; never let it take the page down.
    console.error('[christmas] raised lookup failed:', err);
    return cache?.raised ?? 0;
  }
}
