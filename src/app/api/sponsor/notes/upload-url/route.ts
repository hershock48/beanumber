/**
 * POST /api/sponsor/notes/upload-url
 *
 * Hands the browser a one-time URL to upload a letter file straight
 * to Supabase Storage. Used for PDFs and Word docs, which the
 * composer cannot shrink: sending them through /api/sponsor/notes/photo
 * as base64 hit Vercel's 4.5 MB request cap, so any scan over ~3.3 MB
 * failed. A class's letters scanned as one PDF is well past that
 * (Mrs. Wood's first grade on #231, 2026-12-03).
 *
 * Body: { filename: string, contentType: string, size: number }
 * Response: 200 { ok, uploadUrl, publicUrl, path }
 *
 * Auth: a sponsor session (same check as the photo route; the note
 * POST still decides who may write to which kid) or an admin session,
 * which lets us test the path end to end from the admin side.
 *
 * Files land under penpal-outbound/<email>/ like every other sponsor
 * upload. Cap: 45 MB, under the bucket's own 50 MB limit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createDirectUpload } from '@/lib/storage';
import { SESSION } from '@/lib/constants';
import { verifyAdminToken } from '@/lib/auth';

const ALLOWED_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const MAX_DIRECT_UPLOAD_BYTES = 45 * 1024 * 1024;

async function getViewerEmail(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(SESSION.COOKIE_NAME);
    if (!raw) return null;
    const session = JSON.parse(raw.value);
    if (new Date(session.expires) < new Date()) return null;
    const email = (session.email as string | undefined)?.trim().toLowerCase();
    return email && email.length > 0 ? email : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const email = await getViewerEmail();
  const scope = email ?? (verifyAdminToken(request) ? 'admin' : null);
  if (!scope) {
    return NextResponse.json({ error: 'Sign in to upload a letter.' }, { status: 401 });
  }

  let body: { filename?: string; contentType?: string; size?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const filename = (body.filename ?? '').trim();
  const contentType = (body.contentType ?? '').trim().toLowerCase();
  const size = Number(body.size ?? 0);

  if (!filename) {
    return NextResponse.json({ error: 'Missing filename.' }, { status: 400 });
  }
  if (!ALLOWED_TYPES.has(contentType)) {
    return NextResponse.json(
      { error: 'Letters upload as a PDF or a Word document (.doc / .docx).' },
      { status: 400 }
    );
  }
  if (!Number.isFinite(size) || size <= 0) {
    return NextResponse.json({ error: 'Missing file size.' }, { status: 400 });
  }
  if (size > MAX_DIRECT_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: 'That file is over 45 MB. Split it into two uploads and send them as two letters.' },
      { status: 413 }
    );
  }

  try {
    const result = await createDirectUpload({
      kind: 'penpal-outbound',
      scope,
      filename,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error(
      '[sponsor/notes/upload-url] failed:',
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { error: 'Upload failed. Try again in a moment.' },
      { status: 500 }
    );
  }
}
