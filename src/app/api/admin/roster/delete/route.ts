/**
 * POST /api/admin/roster/delete
 *   Body: { shirtNumber: number, action: 'request' | 'delete' | 'reject' }
 *
 * Kevin, 2026-12-26: nothing from the campus waits on him, so either
 * login deletes.
 *   - delete (anyone): hard-delete the children row. The full row is
 *     kept in the audit log, and Kevin gets an email when the campus
 *     did it.
 *   - request (anyone): the old first step. Stamps
 *     deletionRequestedAt. The editor no longer sends it; it stays so
 *     a tab opened before this change does not delete on a tap that
 *     only asked to request.
 *   - reject (anyone): clear a request left waiting, without deleting.
 *
 * Safety checks (fire on every 'delete' and 'request'):
 *   - Refuse if a shirt was already assigned/shipped.
 *   - Refuse if shirtBuyerEmail is set.
 *   - Refuse if any non-trivial Sponsorship row links to this kid.
 *   - Refuse if the kid is in a shirt batch: numbers point at them.
 *
 * Errors:
 *   401 unauthorized
 *   400 bad request
 *   409 safety check blocked the delete
 *   404 kid not found
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/auth';
import { getAdminRole } from '@/lib/admin-session';
import { db } from '@/lib/db/client';
import { children, sponsorships } from '@/lib/db/schema';
import { audit } from '@/lib/db/mutations';
import { and, eq, inArray, or } from 'drizzle-orm';
import { listBatches } from '@/lib/cycle';
import { sendEmail } from '@/lib/email';

const KEVIN = { email: 'Kevin@beanumber.org', name: 'Kevin' };

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Tell Kevin after the campus deletes a kid. Never blocks the delete. */
async function tellKevin(name: string, shirtNumber: number, childId: string | null) {
  try {
    await sendEmail({
      to: KEVIN,
      subject: `Simon deleted ${name} (#${shirtNumber}) from the roster`,
      html:
        `<p>Simon deleted ${esc(name)} (#${shirtNumber}${childId ? `, ${esc(childId)}` : ''}) from the roster.</p>` +
        '<p>Nobody had bought that number, held it or sponsored the kid, and the kid was not in a shirt batch. ' +
        'The full record is saved in the change log, so it can be put back.</p>',
    });
  } catch (err) {
    console.warn('[roster/delete] note to Kevin failed (non-fatal):', err);
  }
}

async function findKid(shirtNumber: number) {
  const rows = await db
    .select()
    .from(children)
    .where(eq(children.shirtNumber, shirtNumber))
    .limit(1);
  return rows[0] || null;
}

async function safetyCheck(
  kid: Awaited<ReturnType<typeof findKid>>
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!kid) return { ok: false, reason: 'Kid not found' };
  const displayName = kid.displayName || kid.firstName || `Kid #${kid.shirtNumber}`;
  if (kid.shirtAssignedAt) {
    return {
      ok: false,
      reason: `${displayName} has a shirt assigned already (someone bought their number). Clear shirtAssignedAt first if you really want to delete.`,
    };
  }
  if (kid.shirtBuyerEmail) {
    return {
      ok: false,
      reason: `${displayName} has a shirt buyer email on file. Clear shirtBuyerEmail first if you really want to delete.`,
    };
  }
  const live = await db
    .select({ id: sponsorships.id })
    .from(sponsorships)
    .where(
      and(
        or(eq(sponsorships.childId, kid.id), eq(sponsorships.childIdLegacy, kid.childId)),
        inArray(sponsorships.status, [
          'Active',
          'Holder',
          'Awaiting Sponsor',
          'Pending Review',
          'Published',
        ])
      )
    )
    .limit(10);
  if (live.length > 0) {
    return {
      ok: false,
      reason: `${displayName} is linked to ${live.length} sponsorship${
        live.length === 1 ? '' : 's'
      }. Cancel ${live.length === 1 ? 'it' : 'them'} before deleting.`,
    };
  }
  // A kid in a shirt batch has numbers pointing at them, sold or not.
  // Deleting the row would leave those numbers with nobody behind them.
  if (kid.childId) {
    const batches = await listBatches();
    if (batches.some(b => b.snapshot.includes(kid.childId as string))) {
      return {
        ok: false,
        reason: `${displayName} is in a shirt batch, so shirt numbers already point to them. They cannot be deleted.`,
      };
    }
  }
  return { ok: true };
}

export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { shirtNumber?: number; action?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const shirtNumber = body.shirtNumber;
  const action = body.action;
  if (typeof shirtNumber !== 'number' || !Number.isInteger(shirtNumber) || shirtNumber < 1) {
    return NextResponse.json(
      { error: 'shirtNumber must be a positive integer' },
      { status: 400 }
    );
  }
  if (!action || !['request', 'delete', 'reject'].includes(action)) {
    return NextResponse.json(
      { error: 'action must be request, delete, or reject' },
      { status: 400 }
    );
  }

  // Either login deletes. The safety checks are what protect a kid.
  const role = (await getAdminRole()) || 'admin';

  const kid = await findKid(shirtNumber);
  if (!kid) {
    return NextResponse.json(
      { error: `No kid found for shirt #${shirtNumber}` },
      { status: 404 }
    );
  }
  const displayName = kid.displayName || kid.firstName || `Kid #${shirtNumber}`;

  try {
    // ─── REQUEST ────────────────────────────────────────────────
    if (action === 'request') {
      if (kid.deletionRequestedAt) {
        return NextResponse.json({ ok: true, alreadyRequested: true });
      }
      const safe = await safetyCheck(kid);
      if (!safe.ok) {
        return NextResponse.json({ error: safe.reason }, { status: 409 });
      }
      await db
        .update(children)
        .set({ deletionRequestedAt: new Date(), updatedAt: new Date() })
        .where(eq(children.id, kid.id));
      await audit({
        table: 'children',
        recordId: kid.id,
        action: 'UPDATE',
        actorType: 'admin',
        actorId: role || 'admin',
        before: kid as unknown as Record<string, unknown>,
        after: { ...(kid as unknown as Record<string, unknown>), deletionRequestedAt: new Date() },
      });
      return NextResponse.json({ ok: true, action: 'request', name: displayName });
    }

    // ─── REJECT ─────────────────────────────────────────────────
    if (action === 'reject') {
      await db
        .update(children)
        .set({ deletionRequestedAt: null, updatedAt: new Date() })
        .where(eq(children.id, kid.id));
      await audit({
        table: 'children',
        recordId: kid.id,
        action: 'UPDATE',
        actorType: 'admin',
        actorId: role || 'admin',
        before: kid as unknown as Record<string, unknown>,
        after: { ...(kid as unknown as Record<string, unknown>), deletionRequestedAt: null },
      });
      return NextResponse.json({ ok: true, action: 'reject', name: displayName });
    }

    // ─── DELETE ──────────────────────────────────────────────────
    const safe = await safetyCheck(kid);
    if (!safe.ok) {
      return NextResponse.json({ error: safe.reason }, { status: 409 });
    }
    await db.delete(children).where(eq(children.id, kid.id));
    await audit({
      table: 'children',
      recordId: kid.id,
      action: 'DELETE',
      actorType: 'admin',
      actorId: role || 'admin',
      before: kid as unknown as Record<string, unknown>,
    });
    if (role === 'simon') {
      await tellKevin(displayName, shirtNumber, kid.childId ?? null);
    }
    return NextResponse.json({
      ok: true,
      action: 'delete',
      name: displayName,
      shirtNumber,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unexpected error' },
      { status: 500 }
    );
  }
}
