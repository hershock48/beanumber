/**
 * POST /api/admin/numbers/release — free a shirt number from a hold
 * that's wrong, so the person who really has the shirt can claim it.
 *
 * Body: { sponsorshipId: string, number: number }
 *
 * Kevin, 2026-12-04: "the worst case is that someone gets the wrong
 * number, goes to change it and then can't." This is the button that
 * makes "change it" possible without a developer.
 *
 * Releasing deletes nothing. The row stays, with no number and no kid:
 * the same state as a shirt buyer who hasn't claimed yet, so that
 * person's next claim binds to it (lib/claim-number). The kid it
 * pointed to is kept in previous_child_ids, and an audit_log row
 * ('number_release') records who held what.
 *
 * Kevin never picks a kid for anyone here (CLAUDE.md non-negotiable 1):
 * this only removes a hold. The right person claims the number
 * themselves. Rows paying $25 a month are refused (lib/number-status
 * isReleasable): moving one changes who they sponsor.
 */
import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { requireAdminAuth } from '@/lib/auth';
import { getAdminRole } from '@/lib/admin-session';
import { db } from '@/lib/db/client';
import { auditLog, sponsorships } from '@/lib/db/schema';
import { isReleasable, lookupNumber } from '@/lib/number-status';

export async function POST(request: NextRequest) {
  try {
    requireAdminAuth(request);
  } catch {
    return NextResponse.json({ error: 'Admin authentication required' }, { status: 401 });
  }
  // Same gate as the page: the campus login never changes who holds a number.
  if ((await getAdminRole()) === 'simon') {
    return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  }

  let body: { sponsorshipId?: unknown; number?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  const id = typeof body.sponsorshipId === 'string' ? body.sponsorshipId : '';
  const n = typeof body.number === 'number' ? body.number : Number(body.number);
  if (!id || !Number.isInteger(n) || n < 1) {
    return NextResponse.json({ error: 'sponsorshipId and number are required' }, { status: 400 });
  }

  // Only a row that holds THIS number, read fresh, can be released.
  const lookup = await lookupNumber(n);
  const hold = lookup.holds.find(h => h.sponsorshipId === id);
  if (!hold) {
    return NextResponse.json(
      { error: `That person doesn't hold #${n} anymore. Reload the page.` },
      { status: 409 }
    );
  }
  if (!isReleasable(hold)) {
    return NextResponse.json(
      {
        error: `${hold.email} pays $${hold.monthlyAmount} a month for this kid. Moving them changes who they sponsor, so that one is done by hand.`,
      },
      { status: 409 }
    );
  }

  const [row] = await db.select().from(sponsorships).where(eq(sponsorships.id, id)).limit(1);
  if (!row) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const previous = [row.previousChildIds, row.childIdLegacy]
    .filter((s): s is string => !!s && s.trim().length > 0)
    .join(',');

  await db
    .update(sponsorships)
    .set({
      claimedShirtNumber: null,
      childId: null,
      childIdLegacy: null,
      childDisplayName: null,
      childRevealedAt: null,
      previousChildIds: previous || null,
      lastReassignedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(sponsorships.id, id));

  await db.insert(auditLog).values({
    tableName: 'number_release',
    recordId: randomUUID(),
    action: 'UPDATE',
    changedFields: {
      sponsorshipId: id,
      number: n,
      email: hold.email,
      status: hold.status,
      before: {
        claimedShirtNumber: row.claimedShirtNumber,
        childId: row.childId,
        childIdLegacy: row.childIdLegacy,
        childDisplayName: row.childDisplayName,
      },
    },
    actorId: 'admin',
    actorType: 'admin',
  });

  return NextResponse.json({ ok: true, released: { number: n, email: hold.email } });
}
