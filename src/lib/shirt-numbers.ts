/**
 * Shirt-number assignment for the Printful line.
 *
 * In-house tees get their number when Kevin presses it, at shipping
 * time, and the site never records which number went to whom (the
 * buyer tells us by claiming). A Printful piece is different: the
 * number has to be on the print file before the order is placed, so
 * it is assigned here, at order time, and written to the fulfillment
 * row.
 *
 * The pool is the Active batches (src/lib/cycle.ts), lowest first: the
 * next number is the lowest free one in the lowest Active batch that
 * has any left, so when Batch 4 fills, numbers roll into Batch 5 as
 * long as it is Active too. Every number in a batch resolves to a kid,
 * so any free number is a real relationship. A number is taken when any of these is true:
 *
 *   - a fulfillment row already carries it (Printful rows, portal
 *     reorders, legacy assigned rows)
 *   - a sponsorship row has claimed it
 *   - it is in stocked_numbers (printed on an in-house tee, ever)
 *   - it is a canonical number whose kid is reserved for auction
 *
 * A number held by an open checkout (number_holds) is skipped too, and
 * goes to that checkout when it is paid.
 *
 * One exception to "one number, one piece": a sticker bought with
 * another piece carries that piece's number (src/lib/shared-numbers.ts).
 *
 * Concurrency: the pick and the write happen inside one transaction
 * under a Postgres advisory lock, so two webhook deliveries that land
 * together cannot pick the same number.
 */

import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, gte, isNotNull, lt, lte, sql } from 'drizzle-orm';
import { db, type DbClient } from './db/client';
import { children, fulfillments, numberHolds, sponsorships, stockedNumbers } from './db/schema';
import { listBatches, type BatchRecord } from './cycle';
import { CANONICAL_ROSTER_MAX } from './roster-config';
import { customNumberFromNotes, judgeCustomNumber, type CustomNumberVerdict } from './custom-numbers';
import { followsAnotherPiece, numberLeaders } from './shared-numbers';

const LOCK_KEY = 48_211_7; // arbitrary, only has to be stable

export class NoOpenBatchError extends Error {
  constructor() {
    super('No Active batch: open one on /admin/batches before the Printful line can assign numbers.');
    this.name = 'NoOpenBatchError';
  }
}

export class BatchExhaustedError extends Error {
  constructor(batch: BatchRecord) {
    super(`Batch "${batch.name}" (${batch.startShirtNumber} to ${batch.endShirtNumber}) has no free numbers left.`);
    this.name = 'BatchExhaustedError';
  }
}

/** A picked number someone else got to first, found while opening the checkout. */
export class CustomNumberUnavailableError extends Error {
  constructor(public readonly shirtNumber: number, public readonly verdict: Exclude<CustomNumberVerdict, 'ok'>, public readonly lo: number, public readonly hi: number) {
    super(`Custom number ${shirtNumber} is ${verdict}`);
    this.name = 'CustomNumberUnavailableError';
  }
}

/** Every Active batch, lowest range first: fill the current batch before a later one. */
async function activeBatches(): Promise<BatchRecord[]> {
  const all = await listBatches();
  const active = all.filter(b => b.status === 'Active');
  if (active.length === 0) throw new NoOpenBatchError();
  active.sort((a, b) => a.startShirtNumber - b.startShirtNumber);
  return active;
}

/**
 * The `count` lowest free numbers across the Active batches, lowest
 * batch first. Open holds count as taken. Fewer when every batch runs out.
 */
async function freeAcross(q: Q, batches: BatchRecord[], count: number, alsoTaken: Iterable<number> = []): Promise<number[]> {
  const out: number[] = [];
  for (const b of batches) {
    if (out.length >= count) break;
    const lo = b.startShirtNumber;
    const hi = b.endShirtNumber;
    const taken = await takenInRange(q, lo, hi);
    for (const n of await activeHolds(q, lo, hi)) taken.add(n);
    for (const n of alsoTaken) taken.add(n);
    for (const n of out) taken.add(n);
    out.push(...lowestFree(lo, hi, taken, count - out.length));
  }
  return out;
}

/** The batch being filled now: the lowest Active one with a free number left, else the last. */
async function fillingBatch(q: Q, batches: BatchRecord[]): Promise<BatchRecord> {
  const next = (await freeAcross(q, batches, 1))[0];
  return batches.find(b => next != null && next >= b.startShirtNumber && next <= b.endShirtNumber) ?? batches[batches.length - 1];
}

// Anything that can run a query: the db itself or an open transaction.
type Q = Pick<DbClient, 'select' | 'execute'>;

/** Every number in [lo, hi] already spoken for: printed, ordered, claimed, or held for auction. Holds are separate. */
async function takenInRange(q: Q, lo: number, hi: number): Promise<Set<number>> {
  const taken = new Set<number>();

  const usedRows = await q
    .select({ n: fulfillments.orderNumber })
    .from(fulfillments)
    .where(and(isNotNull(fulfillments.orderNumber), gte(fulfillments.orderNumber, lo), lte(fulfillments.orderNumber, hi)));
  for (const r of usedRows) if (r.n != null) taken.add(r.n);

  const claimedRows = await q
    .select({ n: sponsorships.claimedShirtNumber })
    .from(sponsorships)
    .where(and(isNotNull(sponsorships.claimedShirtNumber), gte(sponsorships.claimedShirtNumber, lo), lte(sponsorships.claimedShirtNumber, hi)));
  for (const r of claimedRows) if (r.n != null) taken.add(r.n);

  const stocked = await q
    .select({ n: stockedNumbers.shirtNumber })
    .from(stockedNumbers)
    .where(and(gte(stockedNumbers.shirtNumber, lo), lte(stockedNumbers.shirtNumber, hi)));
  for (const r of stocked) taken.add(r.n);

  if (lo <= CANONICAL_ROSTER_MAX) {
    const reserved = await q
      .select({ n: children.shirtNumber })
      .from(children)
      .where(and(eq(children.reservedForAuction, true), isNotNull(children.shirtNumber)));
    for (const r of reserved) if (r.n != null) taken.add(r.n);
  }

  return taken;
}

/**
 * True once migration 0022 has made number_holds with its `custom`
 * column (an earlier draft of 0022 had none). Asked before any
 * holds query, because a failed query inside a transaction would abort
 * the whole number assignment. Cached once it is true.
 */
let holdsTableSeen = false;
async function holdsTableExists(q: Q): Promise<boolean> {
  if (holdsTableSeen) return true;
  const res = await q.execute(
    sql`select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'number_holds' and column_name = 'custom') as ok`
  );
  const rows = (Array.isArray(res) ? res : (res as { rows?: unknown[] }).rows ?? []) as { ok?: boolean }[];
  holdsTableSeen = Boolean(rows[0]?.ok);
  return holdsTableSeen;
}

/**
 * True once migration 0023 lets a sticker share a number: the database
 * refuses two Printful rows on one number, and 0023 leaves stickers out
 * of that rule. Until then a sticker gets its own number, as before.
 * Cached once it is true.
 */
let stickersShareSeen = false;
async function stickersCanShare(q: Q): Promise<boolean> {
  if (stickersShareSeen) return true;
  const res = await q.execute(
    sql`select not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'fulfillments_printful_number_uq' and indexdef not like '%sticker%') as ok`
  );
  const rows = (Array.isArray(res) ? res : (res as { rows?: unknown[] }).rows ?? []) as { ok?: boolean }[];
  stickersShareSeen = Boolean(rows[0]?.ok);
  return stickersShareSeen;
}

/** Numbers held by checkouts still open, other than `exceptSession`'s own. */
async function activeHolds(q: Q, lo: number, hi: number, exceptSession?: string | null): Promise<Set<number>> {
  const held = new Set<number>();
  if (!(await holdsTableExists(q))) return held;
  const rows = await q
    .select({ n: numberHolds.shirtNumber, sid: numberHolds.stripeSessionId })
    .from(numberHolds)
    .where(and(gte(numberHolds.shirtNumber, lo), lte(numberHolds.shirtNumber, hi), gt(numberHolds.expiresAt, new Date())));
  for (const r of rows) if (!exceptSession || r.sid !== exceptSession) held.add(r.n);
  return held;
}

/** The `count` lowest numbers in [lo, hi] not in `taken`. Fewer if the range runs out. */
export function lowestFree(lo: number, hi: number, taken: Set<number>, count = 1): number[] {
  const out: number[] = [];
  for (let n = lo; n <= hi && out.length < count; n++) if (!taken.has(n)) out.push(n);
  return out;
}

/**
 * Stamp a number on the fulfillment row, in the same transaction that
 * picks it. A row whose buyer picked a number (src/lib/custom-numbers.ts)
 * gets that number while nobody else has it. Otherwise, if the checkout
 * that paid for this row held numbers, the row gets the lowest of those
 * (so the buyer gets the number the checkout page showed them), leaving
 * picked numbers to their own rows; failing that, the lowest free number
 * in the active batch that no open checkout is holding. If the row
 * already has a number (a retry), that number is returned untouched.
 *
 * A sticker bought with another piece skips all of that and takes that
 * piece's number, giving the piece its number first if it has none yet.
 */
export async function assignNumberToFulfillment(fulfillmentId: string): Promise<number> {
  const batches = await activeBatches();

  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_KEY})`);
    return assignIn(tx, batches, fulfillmentId);
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The assignment itself. Runs inside the caller's transaction, under the lock. */
async function assignIn(tx: Tx, batches: BatchRecord[], fulfillmentId: string): Promise<number> {
  const existing = await tx
    .select({ orderNumber: fulfillments.orderNumber, sessionId: fulfillments.stripeSessionId, notes: fulfillments.notes, productId: fulfillments.productId })
    .from(fulfillments)
    .where(eq(fulfillments.id, fulfillmentId))
    .limit(1);
  if (!existing[0]) throw new Error(`Fulfillment ${fulfillmentId} not found`);
  if (existing[0].orderNumber != null) return existing[0].orderNumber;
  const sessionId = existing[0].sessionId;
  const wanted = customNumberFromNotes(existing[0].notes);

  const hasHolds = await holdsTableExists(tx);

  let pick: number | null = null;

  // A sticker bought with another piece: that piece's number. Canceled
  // rows are left out, so a sticker never follows a piece that was
  // never made.
  if (wanted == null && sessionId && followsAnotherPiece(existing[0].productId) && (await stickersCanShare(tx))) {
    const siblings = (
      await tx
        .select({
          id: fulfillments.id,
          productId: fulfillments.productId,
          source: fulfillments.fulfillmentSource,
          status: fulfillments.printfulStatus,
          orderNumber: fulfillments.orderNumber,
        })
        .from(fulfillments)
        .where(eq(fulfillments.stripeSessionId, sessionId))
        .orderBy(asc(fulfillments.itemIndex), asc(fulfillments.createdAt))
    ).filter(s => s.id === fulfillmentId || s.status !== 'canceled');
    const leaders = numberLeaders(siblings.map(s => ({ productId: s.productId, printful: s.source === 'printful' })));
    const leaderAt = leaders[siblings.findIndex(s => s.id === fulfillmentId)];
    if (leaderAt != null) {
      const leader = siblings[leaderAt];
      pick = leader.orderNumber ?? (await assignIn(tx, batches, leader.id));
    }
  }

  // The buyer's own pick, unless someone else has it now.
  const home = wanted != null ? batches.find(b => wanted >= b.startShirtNumber && wanted <= b.endShirtNumber) : undefined;
  if (pick == null && wanted != null && home) {
    const lo = home.startShirtNumber;
    const hi = home.endShirtNumber;
    const unavailable = await takenInRange(tx, lo, hi);
    for (const n of await activeHolds(tx, lo, hi, sessionId)) unavailable.add(n);
    if (judgeCustomNumber(wanted, lo, hi, unavailable) === 'ok') {
      pick = wanted;
      if (hasHolds) await tx.delete(numberHolds).where(eq(numberHolds.shirtNumber, pick));
    }
  }

  // Then the checkout's own holds, other than the numbers it picked.
  // A row whose pick was lost skips these: they are the numbers the
  // checkout page showed its other rows.
  if (pick == null && wanted == null && sessionId && hasHolds) {
    const mine = await tx
      .select({ n: numberHolds.shirtNumber })
      .from(numberHolds)
      .where(and(eq(numberHolds.stripeSessionId, sessionId), eq(numberHolds.custom, false)))
      .orderBy(numberHolds.shirtNumber);
    for (const { n } of mine) {
      if ((await takenInRange(tx, n, n)).size === 0) {
        pick = n;
        break;
      }
    }
    if (pick != null) await tx.delete(numberHolds).where(eq(numberHolds.shirtNumber, pick));
  }

  if (pick == null) {
    // Every open hold stays out, this checkout's too: what is left of
    // its own holds is a number another of its rows picked.
    pick = (await freeAcross(tx, batches, 1))[0] ?? null;
  }
  if (pick == null) throw new BatchExhaustedError(batches[batches.length - 1]);

  await tx
    .update(fulfillments)
    .set({ orderNumber: pick, updatedAt: new Date() })
    .where(eq(fulfillments.id, fulfillmentId));

  return pick;
}

// ── Holds and the next number up ───────────────────────────────

/** How long a checkout holds its numbers. Stripe's shortest checkout window is 30 minutes. */
export const HOLD_MINUTES = 31;
/** Extra time a hold outlives its checkout, for a payment that lands right at the end. */
const HOLD_GRACE_MINUTES = 10;

export interface Hold {
  holdId: string;
  numbers: number[];
  /** When the Stripe checkout page closes (ISO). */
  checkoutExpiresAt: string;
}

/**
 * Hold the next `count` numbers for a checkout about to open, plus the
 * numbers the buyer picked (`wanted`). Releases `releaseSessionId`'s
 * holds first (the buyer's earlier checkout), so a buyer who goes back
 * and forth keeps the same numbers. Returns null when there is nothing
 * to hold from: no Active batch, migration 0022 not applied, or the
 * batch has run out. A picked number someone else has throws
 * CustomNumberUnavailableError, and nothing is held.
 */
export async function holdNextNumbers(count: number, releaseSessionId?: string | null, wanted: number[] = []): Promise<Hold | null> {
  if (count <= 0 && wanted.length === 0) return null;
  let batches: BatchRecord[];
  try {
    batches = await activeBatches();
  } catch {
    return null;
  }
  const now = Date.now();
  const checkoutExpires = new Date(now + HOLD_MINUTES * 60_000);
  const holdExpires = new Date(checkoutExpires.getTime() + HOLD_GRACE_MINUTES * 60_000);
  const holdId = randomUUID();

  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_KEY})`);
    if (!(await holdsTableExists(tx))) return null;

    if (releaseSessionId) await tx.delete(numberHolds).where(eq(numberHolds.stripeSessionId, releaseSessionId));
    await tx.delete(numberHolds).where(lt(numberHolds.expiresAt, new Date(now)));

    if (wanted.length > 0) {
      const batch = await fillingBatch(tx, batches);
      const lo = batch.startShirtNumber;
      const hi = batch.endShirtNumber;
      const taken = await takenInRange(tx, lo, hi);
      for (const n of await activeHolds(tx, lo, hi)) taken.add(n);
      for (const n of wanted) {
        const verdict = judgeCustomNumber(n, lo, hi, taken);
        if (verdict !== 'ok') throw new CustomNumberUnavailableError(n, verdict, lo, hi);
        taken.add(n);
      }
    }
    const numbers = await freeAcross(tx, batches, count, wanted);
    if (numbers.length < count) return null;

    await tx.insert(numberHolds).values([
      ...wanted.map(n => ({ shirtNumber: n, holdId, custom: true, expiresAt: holdExpires })),
      ...numbers.map(n => ({ shirtNumber: n, holdId, expiresAt: holdExpires })),
    ]);
    return { holdId, numbers: [...wanted, ...numbers].sort((a, b) => a - b), checkoutExpiresAt: checkoutExpires.toISOString() };
  });
}

/**
 * Whether a buyer can pick `n` right now, for the cart's number box.
 * Open checkouts count as taken. `lo`/`hi` are the Active batch, for
 * the message; null when no batch is Active or migration 0022 is not
 * applied, because a pick could not be held.
 */
export async function checkCustomNumber(n: number, ownSessionId?: string | null): Promise<{ verdict: CustomNumberVerdict; lo: number; hi: number } | null> {
  let batch: BatchRecord;
  try {
    batch = await fillingBatch(db, await activeBatches());
  } catch {
    return null;
  }
  if (!(await holdsTableExists(db))) return null;
  const lo = batch.startShirtNumber;
  const hi = batch.endShirtNumber;
  if (n < lo || n > hi) return { verdict: 'outside', lo, hi };
  const taken = await takenInRange(db, n, n);
  for (const h of await activeHolds(db, n, n, ownSessionId)) taken.add(h);
  return { verdict: judgeCustomNumber(n, lo, hi, taken), lo, hi };
}

/** Tie a hold to the Stripe session it was made for. */
export async function attachHoldToSession(holdId: string, sessionId: string): Promise<void> {
  // One retry: an untied hold reads as someone else's, which would cost
  // a buyer the number they picked.
  const tie = () => db.update(numberHolds).set({ stripeSessionId: sessionId }).where(eq(numberHolds.holdId, holdId));
  try {
    await tie();
  } catch {
    await new Promise(r => setTimeout(r, 300));
    await tie();
  }
}

/** Let a hold go (its checkout failed to open). */
export async function releaseHold(holdId: string): Promise<void> {
  await db.delete(numberHolds).where(eq(numberHolds.holdId, holdId));
}

/** Let a checkout's holds go (it expired). Quiet when migration 0022 is not applied. */
export async function releaseHoldsForSession(sessionId: string): Promise<void> {
  if (!(await holdsTableExists(db))) return;
  await db.delete(numberHolds).where(eq(numberHolds.stripeSessionId, sessionId));
}

/**
 * Where the lowest Active batch starts and the number the next shirt
 * gets, which can be in a later Active batch once the first fills.
 * Null when no batch is Active or every one is full.
 */
export async function numberFrontier(): Promise<{ batchStart: number; nextUp: number } | null> {
  let batches: BatchRecord[];
  try {
    batches = await activeBatches();
  } catch {
    return null;
  }
  const next = (await freeAcross(db, batches, 1))[0];
  return next == null ? null : { batchStart: batches[0].startShirtNumber, nextUp: next };
}

// ── Stocked numbers (admin) ─────────────────────────────────────

export async function listStockedNumbers(): Promise<number[]> {
  const rows = await db.select({ n: stockedNumbers.shirtNumber }).from(stockedNumbers).orderBy(stockedNumbers.shirtNumber);
  return rows.map(r => r.n);
}

/** Replace the whole list. The admin page edits it as one text field. */
export async function replaceStockedNumbers(numbers: number[]): Promise<number[]> {
  const clean = Array.from(new Set(numbers.filter(n => Number.isInteger(n) && n > 0))).sort((a, b) => a - b);
  await db.transaction(async tx => {
    await tx.delete(stockedNumbers);
    if (clean.length > 0) {
      await tx.insert(stockedNumbers).values(clean.map(n => ({ shirtNumber: n })));
    }
  });
  return clean;
}

/** Parse "1-53, 60, 62" style input from the admin textarea. */
export function parseNumberList(text: string): number[] {
  const out: number[] = [];
  for (const token of text.split(/[\s,;]+/).filter(Boolean)) {
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (range) {
      const a = parseInt(range[1], 10);
      const b = parseInt(range[2], 10);
      if (a <= b && b - a <= 10_000) for (let n = a; n <= b; n++) out.push(n);
      continue;
    }
    const n = parseInt(token, 10);
    if (Number.isInteger(n) && n > 0) out.push(n);
  }
  return out;
}
