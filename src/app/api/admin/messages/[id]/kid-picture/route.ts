/**
 * POST /api/admin/messages/[id]/kid-picture
 *
 * The campus uploads a picture of the kid to go with their penpal reply.
 * Upload only: the address returned here is saved by POST .../reply (new
 * reply) or PUT .../pictures (reply already on file).
 *
 * The picture is re-saved before it is stored, which turns it the right
 * way up, caps it at 1600px and drops everything the phone wrote into
 * the file, the GPS location included.
 *
 * Body: { dataBase64: string }   no "data:" prefix, under ~3 MB raw
 * Auth: admin cookie (Kevin or the campus login).
 */

import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { kidMessages } from '@/lib/db/schema';
import { getAdminRole } from '@/lib/admin-session';
import { uploadAttachment } from '@/lib/storage';
import { cleanPicture } from '@/lib/clean-picture';
import { KID_PICTURE_FOLDER } from '@/lib/kid-pictures';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await getAdminRole())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Message not found.' }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as { dataBase64?: unknown } | null;
  const dataBase64 = typeof body?.dataBase64 === 'string' ? body.dataBase64.trim() : '';
  if (!dataBase64) {
    return NextResponse.json({ error: 'No picture came through. Try again.' }, { status: 400 });
  }

  const [message] = await db
    .select({ id: kidMessages.id })
    .from(kidMessages)
    .where(eq(kidMessages.id, id))
    .limit(1);
  if (!message) {
    return NextResponse.json({ error: 'Message not found.' }, { status: 404 });
  }

  let picture: Buffer;
  try {
    picture = await cleanPicture(Buffer.from(dataBase64, 'base64'));
  } catch {
    return NextResponse.json(
      {
        error:
          "That file won't open as a picture. Save it as a JPEG, or take a screenshot of it and add that.",
      },
      { status: 400 }
    );
  }

  try {
    const { publicUrl } = await uploadAttachment({
      kind: KID_PICTURE_FOLDER,
      scope: id,
      filename: 'picture.jpg',
      contentType: 'image/jpeg',
      data: picture.toString('base64'),
    });
    return NextResponse.json({ ok: true, publicUrl });
  } catch (err) {
    console.error('[kid-picture] upload failed:', err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: 'Upload failed. Try again in a moment.' }, { status: 500 });
  }
}
