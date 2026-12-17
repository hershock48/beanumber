/**
 * Admin · Donor — take a person off the past donor list, or put them back.
 *
 * POST /api/admin/donor/<id>/outreach
 *   Body: { mark: 'elsewhere' | 'off' | 'back', ids?: string[] }
 *
 * `ids` is every donor row for the same person (see past-donors.ts), so
 * a mark covers both of their emails. Only `donor_status` changes.
 *
 * Auth: admin only. The campus login is refused by verifyAdminToken.
 */
import { NextRequest, NextResponse } from 'next/server';
import { inArray } from 'drizzle-orm';
import { verifyAdminToken } from '@/lib/auth';
import { db } from '@/lib/db/client';
import { donors } from '@/lib/db/schema';
import { audit } from '@/lib/db/mutations';
import { BACK_ON_LIST, GIVES_ELSEWHERE, NOT_REACHING_OUT } from '@/lib/admin/past-donors';

const STATUS: Record<string, string> = {
  elsewhere: GIVES_ELSEWHERE,
  off: NOT_REACHING_OUT,
  back: BACK_ON_LIST,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!verifyAdminToken(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { mark?: unknown; ids?: unknown } | null;
  const status = typeof body?.mark === 'string' && Object.hasOwn(STATUS, body.mark) ? STATUS[body.mark] : null;
  const ids = [...new Set([id, ...(Array.isArray(body?.ids) ? body.ids : [])])];
  if (!status || ids.length > 10 || !ids.every(x => typeof x === 'string' && UUID.test(x))) {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  }

  try {
    const before = await db.select().from(donors).where(inArray(donors.id, ids));
    if (before.length === 0) return NextResponse.json({ error: 'Donor not found' }, { status: 404 });
    const after = await db
      .update(donors)
      .set({ donorStatus: status, updatedAt: new Date() })
      .where(inArray(donors.id, ids))
      .returning();
    for (const row of after) {
      await audit({
        table: 'donors',
        recordId: row.id,
        action: 'UPDATE',
        actorType: 'admin',
        actorId: 'admin',
        before: (before.find(b => b.id === row.id) ?? null) as Record<string, unknown> | null,
        after: row as Record<string, unknown>,
      });
    }
    return NextResponse.json({ ok: true, updated: after.length });
  } catch (err) {
    console.error('[donor/outreach] save failed', err);
    return NextResponse.json({ error: 'That didn’t save. Try again.' }, { status: 500 });
  }
}
