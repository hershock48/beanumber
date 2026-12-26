/**
 * POST /api/admin/roster/photo-delete
 *   Body: {
 *     shirtNumber: number,
 *     url: string,
 *     kind?: 'photo' | 'main_photo' | 'report_card' | 'letter',
 *   }
 *
 * Takes one file off a kid's record: an extra photo (the default),
 * the main photo, a report card or a letter. The file is matched by
 * its whole address.
 *
 * Until 2026-12-26 this matched on a piece of the address. Every
 * photo sits in a folder named `profile-photos`, so removing the main
 * photo (sent as "profile") removed every photo the kid had, and
 * removing any other photo (sent as "photo-0") found nothing.
 *
 * Who may remove what is in mayRemove(): Kevin anything; Simon the
 * files only a sponsor or number holder sees, so he can fix a wrong
 * upload; the main photo stays Kevin's.
 *
 * The file itself stays in storage and the change is in the audit
 * log, so a removal can be put back.
 *
 * Auth: cookie or X-Admin-Token.
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/auth';
import { getAdminRole } from '@/lib/admin-session';
import { db } from '@/lib/db/client';
import { children } from '@/lib/db/schema';
import { audit } from '@/lib/db/mutations';
import { eq } from 'drizzle-orm';
import { mayRemove, withoutFile, withoutPhoto } from '@/lib/more-photos';

type RemoveKind = 'photo' | 'main_photo' | 'report_card' | 'letter';
const KINDS: RemoveKind[] = ['photo', 'main_photo', 'report_card', 'letter'];

export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { shirtNumber?: number; url?: string; photoUrl?: string; kind?: RemoveKind };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const shirtNumber = body.shirtNumber;
  const kind: RemoveKind = body.kind ?? 'photo';
  const target = (body.url || body.photoUrl || '').trim();
  if (typeof shirtNumber !== 'number' || !Number.isInteger(shirtNumber)) {
    return NextResponse.json({ error: 'shirtNumber required' }, { status: 400 });
  }
  if (!KINDS.includes(kind)) {
    return NextResponse.json(
      { error: 'kind must be photo, main_photo, report_card, or letter' },
      { status: 400 }
    );
  }
  if (!target) {
    return NextResponse.json({ error: 'url required' }, { status: 400 });
  }

  const role = await getAdminRole();
  if (!mayRemove(role, kind)) {
    return NextResponse.json(
      {
        error:
          kind === 'main_photo'
            ? 'Only Kevin can remove the main photo.'
            : 'Admin role required',
      },
      { status: 403 }
    );
  }

  try {
    const kid = (
      await db
        .select()
        .from(children)
        .where(eq(children.shirtNumber, shirtNumber))
        .limit(1)
    )[0];
    if (!kid) {
      return NextResponse.json(
        { error: `No kid for shirt #${shirtNumber}` },
        { status: 404 }
      );
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    let removed = false;
    if (kind === 'photo') {
      const result = withoutPhoto(kid.photoUrls, target);
      removed = result.removed;
      patch.photoUrls = result.next;
    } else if (kind === 'main_photo') {
      removed = !!kid.profilePhotoUrl && kid.profilePhotoUrl === target;
      // The page shows no photo until a new main photo is added. None
      // of the extra photos is moved up: only a sponsor or number
      // holder sees those, and the main photo is public.
      patch.profilePhotoUrl = null;
      // An older upload could leave the same picture in the extra
      // photos as well. It goes from there too, or the photo just
      // removed would show up again among the kid's other photos.
      if (removed) patch.photoUrls = withoutPhoto(kid.photoUrls, target).next;
    } else if (kind === 'report_card') {
      const result = withoutFile(kid.reportCardUrls, target);
      removed = result.removed;
      patch.reportCardUrls = result.next;
    } else {
      const result = withoutFile(kid.letterUrls, target);
      removed = result.removed;
      patch.letterUrls = result.next;
    }

    if (!removed) {
      return NextResponse.json(
        { error: "That file isn't on this kid (already removed?)." },
        { status: 404 }
      );
    }

    await db.update(children).set(patch).where(eq(children.id, kid.id));

    await audit({
      table: 'children',
      recordId: kid.id,
      action: 'UPDATE',
      actorType: 'admin',
      actorId: role || 'admin',
      before: kid as unknown as Record<string, unknown>,
      after: { ...(kid as unknown as Record<string, unknown>), ...patch },
    });

    return NextResponse.json({ ok: true, kind });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unexpected error' },
      { status: 500 }
    );
  }
}
