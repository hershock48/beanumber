/**
 * PUT /api/admin/messages/[id]/pictures
 *
 * Change the pictures on a reply that is already on file. [id] is the
 * kid's reply, not the sponsor's note. The list sent replaces the list
 * saved, so it covers adding and removing. A removed picture's file is
 * deleted too. No email goes out.
 *
 * Body: { pictures: string[] }   addresses from .../kid-picture
 * Auth: admin cookie (Kevin or the campus login).
 */

import { NextRequest, NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { kidMessages } from '@/lib/db/schema';
import { getAdminRole } from '@/lib/admin-session';
import { deleteAttachment } from '@/lib/storage';
import { cleanKidPictures, kidPicturePath, savedPictures } from '@/lib/kid-pictures';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await getAdminRole())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Reply not found.' }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as { pictures?: unknown } | null;
  if (!Array.isArray(body?.pictures)) {
    return NextResponse.json({ error: 'No pictures came through. Try again.' }, { status: 400 });
  }
  const cleaned = cleanKidPictures(body.pictures);
  if (!cleaned.ok) {
    return NextResponse.json({ error: cleaned.error }, { status: 400 });
  }

  const isReply = and(eq(kidMessages.id, id), eq(kidMessages.direction, 'kid_to_sponsor'));
  const [reply] = await db
    .select({ attachments: kidMessages.attachments })
    .from(kidMessages)
    .where(isReply)
    .limit(1);
  if (!reply) {
    return NextResponse.json({ error: 'Reply not found.' }, { status: 404 });
  }

  const before = savedPictures(reply.attachments);
  const now = new Date();
  const next = cleaned.pictures.map(
    url => before.find(p => p.url === url) ?? { url, uploadedAt: now.toISOString() }
  );
  await db
    .update(kidMessages)
    .set({ attachments: next.length > 0 ? next : null, updatedAt: now })
    .where(isReply);

  for (const old of before) {
    const path = cleaned.pictures.includes(old.url) ? null : kidPicturePath(old.url);
    if (path) await deleteAttachment(path);
  }

  return NextResponse.json({ ok: true, pictures: cleaned.pictures });
}
