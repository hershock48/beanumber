/**
 * Which shirt numbers a visitor can open.
 *
 * Kevin, 2026-12-04: a number should not show its kid until it is out
 * in the world. Typing a number the shirts have not reached shows a
 * locked page instead ("#0318 hasn't been printed yet. It goes on the
 * next shirt."), and a number further ahead says how far away it is.
 *
 * A number is open when any of these is true:
 *   - it is below the active batch (every earlier number is out)
 *   - it was printed on an in-house tee (stocked_numbers)
 *   - someone has claimed it
 *   - an in-house fulfillment row carries it
 *   - a Printful order with it has shipped
 *   - a reorder carries it (its buyer already holds the number)
 *
 * A Printful order that has not shipped keeps its number locked, so
 * the buyer meets the kid when the shirt comes, not at checkout.
 *
 * The lock is on only with TEES_VIA_PRINTFUL. Before that, in-house
 * tees go out without the site knowing their numbers until Kevin
 * enters them as stocked numbers, and a lock would shut real buyers
 * out. Any failure (no Active batch, a query error) opens the number:
 * a buyer locked out of their own kid is worse than an early peek.
 */

import { eq } from 'drizzle-orm';
import { db } from './db/client';
import { fulfillments, sponsorships, stockedNumbers } from './db/schema';
import { TEES_VIA_PRINTFUL } from './products';
import { notesSayReorder } from './printful/orders-copy';
import { numberFrontier } from './shirt-numbers';

export const NUMBER_LOCK_ON = TEES_VIA_PRINTFUL;

export type NumberLock =
  | { state: 'open' }
  /** On a Printful order that has not shipped yet. */
  | { state: 'printing'; n: number }
  /** The next shirt gets it (or it is held in someone's checkout right now). */
  | { state: 'next'; n: number; nextUp: number }
  /** Further ahead than the next shirt. */
  | { state: 'ahead'; n: number; nextUp: number; distance: number };

export interface NumberFacts {
  batchStart: number;
  nextUp: number;
  /** Printed in house, claimed, on an in-house row, or on a shipped Printful order. */
  isOut: boolean;
  /** On a Printful order that has not shipped. */
  isPrinting: boolean;
}

/** The rule, without the database. */
export function classifyNumber(n: number, facts: NumberFacts | null): NumberLock {
  if (!facts || n < facts.batchStart || facts.isOut) return { state: 'open' };
  if (facts.isPrinting) return { state: 'printing', n };
  if (n <= facts.nextUp) return { state: 'next', n, nextUp: facts.nextUp };
  return { state: 'ahead', n, nextUp: facts.nextUp, distance: n - facts.nextUp };
}

export async function getNumberLock(n: number): Promise<NumberLock> {
  if (!NUMBER_LOCK_ON || !Number.isInteger(n) || n <= 0) return { state: 'open' };
  try {
    const frontier = await numberFrontier();
    if (!frontier || n < frontier.batchStart) return { state: 'open' };

    const [stocked, claimed, rows] = await Promise.all([
      db.select({ n: stockedNumbers.shirtNumber }).from(stockedNumbers).where(eq(stockedNumbers.shirtNumber, n)).limit(1),
      db.select({ id: sponsorships.id }).from(sponsorships).where(eq(sponsorships.claimedShirtNumber, n)).limit(1),
      db
        .select({ source: fulfillments.fulfillmentSource, shippedAt: fulfillments.shippedAt, notes: fulfillments.notes })
        .from(fulfillments)
        .where(eq(fulfillments.orderNumber, n)),
    ]);
    // A reorder only exists for a number someone already holds, so it
    // counts as out and never as printing: nobody gets locked out of
    // their own kid while their second shirt prints.
    const outRow = rows.some(r => r.source !== 'printful' || r.shippedAt != null || notesSayReorder(r.notes));
    const printingRow = rows.some(r => r.source === 'printful' && r.shippedAt == null && !notesSayReorder(r.notes));

    return classifyNumber(n, {
      ...frontier,
      isOut: stocked.length > 0 || claimed.length > 0 || outRow,
      isPrinting: printingRow,
    });
  } catch (err) {
    console.warn('[number-lock] check failed, leaving the number open:', err instanceof Error ? err.message : err);
    return { state: 'open' };
  }
}

/** "#0318": four digits, the way the number is printed on the shirt. */
export function shirtNumberLabel(n: number): string {
  return `#${String(n).padStart(4, '0')}`;
}

