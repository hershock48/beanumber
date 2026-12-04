/**
 * "Tell me when we get there": watches on numbers the shirts have not
 * reached, and the one email each watch gets.
 *
 * notifyWatchers() runs after every number assignment (Printful order
 * time). Any unsent watch at or below the new next-up number gets its
 * email. Every call is quiet when migration 0022 is not applied.
 */

import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import { db } from './db/client';
import { numberWatches } from './db/schema';
import { sendEmail } from './email';
import { getEmailConfig } from './env';
import { numberWatchEmail } from './number-emails';
import { numberFrontier } from './shirt-numbers';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';

async function watchesTableExists(): Promise<boolean> {
  const res = await db.execute(sql`select to_regclass('public.number_watches') is not null as ok`);
  const rows = (Array.isArray(res) ? res : (res as { rows?: unknown[] }).rows ?? []) as { ok?: boolean }[];
  return Boolean(rows[0]?.ok);
}

/** Save a watch. False when the table is not there yet. A repeat of the same email and number is fine. */
export async function addWatch(email: string, shirtNumber: number): Promise<boolean> {
  if (!(await watchesTableExists())) return false;
  await db
    .insert(numberWatches)
    .values({ email: email.trim().toLowerCase(), shirtNumber })
    .onConflictDoNothing();
  return true;
}

/** Email every watch the shirts have now reached. Never throws. */
export async function notifyWatchers(): Promise<number> {
  try {
    if (!(await watchesTableExists())) return 0;
    const frontier = await numberFrontier();
    if (!frontier) return 0;
    const due = await db
      .select()
      .from(numberWatches)
      .where(and(isNull(numberWatches.notifiedAt), lte(numberWatches.shirtNumber, frontier.nextUp)));
    let sent = 0;
    for (const w of due) {
      // Claim the row first, so two runs at once never send twice.
      const claimed = await db
        .update(numberWatches)
        .set({ notifiedAt: new Date() })
        .where(and(eq(numberWatches.id, w.id), isNull(numberWatches.notifiedAt)))
        .returning({ id: numberWatches.id });
      if (claimed.length === 0) continue;
      const { subject, html } = numberWatchEmail(w.shirtNumber, frontier.nextUp, SITE_URL);
      try {
        await sendEmail({
          to: { email: w.email, name: w.email },
          from: { email: getEmailConfig().fromEmail, name: 'Kevin at Be A Number' },
          subject,
          html,
        });
        sent++;
      } catch (e) {
        console.warn('[number-watch] email failed:', w.shirtNumber, e instanceof Error ? e.message : e);
      }
    }
    return sent;
  } catch (e) {
    console.warn('[number-watch] notify failed:', e instanceof Error ? e.message : e);
    return 0;
  }
}
