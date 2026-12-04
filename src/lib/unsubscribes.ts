/**
 * Who has unsubscribed, recorded so it sticks.
 *
 * donors.communication_opt_in can't say it: the Stripe webhook inserts
 * every donor with it set to false, so "never asked" and "clicked
 * unsubscribe" are the same value (see send-campus-newsletter.ts). Each
 * valid unsubscribe click writes one audit_log row with table_name
 * 'unsubscribe' and actor_id = the email. Sends that must honor it read
 * emailsThatUnsubscribed().
 */
import { randomUUID } from 'crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { auditLog } from '@/lib/db/schema';

export const UNSUBSCRIBE_TABLE = 'unsubscribe';

export async function recordUnsubscribe(email: string): Promise<void> {
  const e = email.trim().toLowerCase();
  if (!e) return;
  const existing = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.tableName, UNSUBSCRIBE_TABLE), sql`lower(${auditLog.actorId}) = ${e}`))
    .limit(1);
  if (existing.length) return;
  await db.insert(auditLog).values({
    tableName: UNSUBSCRIBE_TABLE,
    recordId: randomUUID(),
    action: 'INSERT',
    changedFields: { email: e },
    actorId: e,
    actorType: 'sponsor',
  });
}

export async function emailsThatUnsubscribed(emails?: string[]): Promise<Set<string>> {
  const lower = emails?.map(e => e.trim().toLowerCase()).filter(Boolean);
  if (lower && lower.length === 0) return new Set();
  const rows = await db
    .select({ e: sql<string>`lower(${auditLog.actorId})` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tableName, UNSUBSCRIBE_TABLE),
        lower ? inArray(sql`lower(${auditLog.actorId})`, lower) : undefined
      )
    );
  return new Set(rows.map(r => r.e));
}
