/**
 * Admin · Roster file upload: attach a report card, a letter or a
 * photo to a kid.
 *
 * POST /api/admin/roster/upload
 * Body: {
 *   shirtNumber: number,
 *   kind: 'report_card' | 'letter' | 'photo' | 'main_photo',
 *   filename: string,
 *   contentType: string,
 *   data: string (base64, no data: prefix),
 *   skipNotify?: boolean,
 * }
 *
 * Or, to email the sponsors once after several files went up:
 *   { shirtNumber, kind: 'report_card' | 'letter', notifyOnly: true }
 *
 * Uploads the file to Supabase Storage, then puts its address on the
 * children row:
 *   - report_card → reportCardUrls
 *   - letter      → letterUrls
 *   - photo       → photoUrls, the kid's extra photos. Only the kid's
 *                   sponsor and the number holder see these, like
 *                   report cards and letters, so they go up at once
 *                   for Kevin and for Simon.
 *   - main_photo  → profilePhotoUrl, the photo the public sees.
 *                   Kevin's goes live. Simon's waits in pendingDraft
 *                   for Kevin to approve.
 *
 * For report_card and letter, emails every active sponsor of this
 * child once (unless skipNotify is true). The editor sends several
 * files with skipNotify and then asks for one email with notifyOnly,
 * so a two-page report card is one email, not two. Photos never
 * notify.
 *
 * Auth: cookie or X-Admin-Token.
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/auth';
import { getAdminRole } from '@/lib/admin-session';
import { FIELD_TO_PENDING_OPTION } from '@/lib/admin/pending-draft';
import { sendEmail } from '@/lib/email';
import { db } from '@/lib/db/client';
import { children, sponsorships } from '@/lib/db/schema';
import { audit } from '@/lib/db/mutations';
import { and, eq, or } from 'drizzle-orm';
import { uploadAttachment } from '@/lib/storage';
import { getEmailConfig } from '@/lib/env';
import { cleanPicture } from '@/lib/clean-picture';
import {
  MAX_MORE_PHOTOS,
  distinctRecipients,
  morePhotosFull,
  morePhotosOf,
  withPhotoAdded,
} from '@/lib/more-photos';

const MAX_BASE64_BYTES = 5 * 1024 * 1024;

type UploadKind = 'report_card' | 'letter' | 'photo' | 'main_photo';
const KINDS: UploadKind[] = ['report_card', 'letter', 'photo', 'main_photo'];

interface AttachmentMeta {
  url: string;
  filename: string;
  size?: number;
  type?: string;
}

export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  // Distinguish Simon's uploads from Kevin's. Simon must not be able
  // to swap the public-facing main photo on his own, so his main
  // photo lands in pendingDraft for Kevin to approve. Report cards,
  // letters and extra photos are seen only by the kid's sponsor and
  // the number holder, so those go up at once under Simon's session.
  const role = await getAdminRole();
  const isSimon = role === 'simon';

  let body: {
    shirtNumber?: number;
    kind?: UploadKind;
    filename?: string;
    contentType?: string;
    data?: string;
    skipNotify?: boolean;
    notifyOnly?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const shirtNumber = body.shirtNumber;
  const kind = body.kind;
  const filename = body.filename;
  const contentType = body.contentType;
  const data = body.data;

  if (typeof shirtNumber !== 'number' || !Number.isInteger(shirtNumber)) {
    return NextResponse.json({ error: 'shirtNumber required' }, { status: 400 });
  }
  if (!kind || !KINDS.includes(kind)) {
    return NextResponse.json(
      { error: 'kind must be report_card, letter, photo, or main_photo' },
      { status: 400 }
    );
  }
  const isPicture = kind === 'photo' || kind === 'main_photo';

  // One email for a batch: the editor uploads every file with
  // skipNotify, then asks for the email once.
  if (body.notifyOnly) {
    if (isPicture) {
      return NextResponse.json({ error: 'Photos do not send an email.' }, { status: 400 });
    }
    try {
      const kid = await kidByShirtNumber(shirtNumber);
      if (!kid) {
        return NextResponse.json(
          { error: `No kid found for shirt #${shirtNumber}` },
          { status: 404 }
        );
      }
      const list = (kind === 'report_card' ? kid.reportCardUrls : kid.letterUrls) || [];
      if (list.length === 0) {
        return NextResponse.json(
          { error: 'Nothing is uploaded yet, so no email was sent.' },
          { status: 409 }
        );
      }
      const notify = await notifySponsorsOfDocument({ kid, shirtNumber, kind });
      return NextResponse.json({ ok: true, kind, notify });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Unexpected error' },
        { status: 500 }
      );
    }
  }

  if (!filename || !contentType || !data) {
    return NextResponse.json(
      { error: 'filename, contentType, and data are required' },
      { status: 400 }
    );
  }
  if (data.length > MAX_BASE64_BYTES) {
    return NextResponse.json(
      { error: 'File too large (max ~3.7 MB). Compress and try again.' },
      { status: 413 }
    );
  }

  try {
    const kid = await kidByShirtNumber(shirtNumber);
    if (!kid) {
      return NextResponse.json(
        { error: `No kid found for shirt #${shirtNumber}` },
        { status: 404 }
      );
    }
    const kidName = kid.firstName || 'This kid';

    // Refuse a full list before the file is stored, so a refusal
    // leaves nothing behind.
    if (kind === 'photo' && morePhotosFull(kid.photoUrls, kid.profilePhotoUrl)) {
      return NextResponse.json(
        {
          error: `${kidName} already has ${MAX_MORE_PHOTOS} photos. Remove one before adding another.`,
        },
        { status: 409 }
      );
    }

    // Every photo is saved again as a plain JPEG first: right way up,
    // 1600px at most, and without what the phone wrote into the file,
    // the GPS location of the campus included.
    let uploadData = data;
    let uploadName = filename;
    let uploadType = contentType;
    if (isPicture) {
      try {
        const clean = await cleanPicture(Buffer.from(data, 'base64'));
        uploadData = clean.toString('base64');
        uploadName = filename.replace(/\.[^./\\]+$/, '') + '.jpg';
        uploadType = 'image/jpeg';
      } catch {
        return NextResponse.json(
          { error: `${filename} is not a photo we can open. Use a JPG or PNG.` },
          { status: 400 }
        );
      }
    }

    const kindToStorageKind: Record<UploadKind, string> = {
      report_card: 'report-cards',
      letter: 'letters',
      photo: 'more-photos',
      main_photo: 'profile-photos',
    };
    const uploadResult = await uploadAttachment({
      kind: kindToStorageKind[kind],
      scope: kid.id,
      filename: uploadName,
      contentType: uploadType,
      data: uploadData,
    });

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    const attachment: AttachmentMeta = {
      url: uploadResult.publicUrl,
      filename: uploadName,
      size: Buffer.byteLength(uploadData, 'base64'),
      type: uploadType,
    };
    // True when the file is waiting for Kevin and is not on the page yet.
    let pending = false;

    if (kind === 'report_card') {
      const existing = (kid.reportCardUrls || []) as AttachmentMeta[];
      patch.reportCardUrls = [...existing, attachment];
    } else if (kind === 'letter') {
      const existing = (kid.letterUrls || []) as AttachmentMeta[];
      patch.letterUrls = [...existing, attachment];
    } else if (kind === 'photo') {
      // An extra photo. Same for Kevin and for Simon: it joins the
      // kid's other photos, which only the sponsor and the number
      // holder see. Each one is added to the list, so several in a row
      // all stay.
      const added = withPhotoAdded(kid.photoUrls, uploadResult.publicUrl, kid.profilePhotoUrl);
      if (!added.ok) {
        return NextResponse.json(
          {
            error: `${kidName} already has ${MAX_MORE_PHOTOS} photos. Remove one before adding another.`,
          },
          { status: 409 }
        );
      }
      patch.photoUrls = added.next;
    } else if (isSimon) {
      // Simon's main photo parks in pendingDraft.profilePhotoUrl.
      // Kevin promotes it from the review queue. The public photo
      // never changes under Simon's session, the same gate as the
      // text fields. `pendingFields` gets `ProfilePhoto` so the
      // review page shows the change.
      const draft = (kid.pendingDraft || {}) as Record<string, unknown>;
      const existingFields = (kid.pendingFields || []) as string[];
      patch.pendingDraft = {
        ...draft,
        profilePhotoUrl: uploadResult.publicUrl,
      };
      const option = FIELD_TO_PENDING_OPTION.profilePhotoUrl;
      patch.pendingFields = existingFields.includes(option)
        ? existingFields
        : [...existingFields, option];
      patch.lastEditedBySimon = new Date();
      pending = true;
    } else {
      // Kevin's main photo goes live. The one it replaces is kept
      // with the kid's other photos, so replacing never loses a
      // picture.
      patch.profilePhotoUrl = uploadResult.publicUrl;
      const others = morePhotosOf(kid.photoUrls, uploadResult.publicUrl);
      const old = kid.profilePhotoUrl;
      patch.photoUrls = old && !others.includes(old) ? [...others, old] : others;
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

    // Sponsor notification.
    let notifyResult: { sent: number; failed: number; skipped?: boolean } = {
      sent: 0,
      failed: 0,
    };
    if (body.skipNotify || isPicture) {
      notifyResult = { sent: 0, failed: 0, skipped: true };
    } else {
      try {
        notifyResult = await notifySponsorsOfDocument({
          kid,
          shirtNumber,
          kind,
        });
      } catch (err) {
        console.warn('[roster/upload] notification failed (non-fatal):', err);
      }
    }

    return NextResponse.json({
      ok: true,
      kind,
      url: uploadResult.publicUrl,
      pending,
      notify: notifyResult,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unexpected error' },
      { status: 500 }
    );
  }
}

async function kidByShirtNumber(shirtNumber: number) {
  const rows = await db
    .select()
    .from(children)
    .where(eq(children.shirtNumber, shirtNumber))
    .limit(1);
  return rows[0] ?? null;
}

async function notifySponsorsOfDocument(opts: {
  kid: typeof children.$inferSelect;
  shirtNumber: number;
  kind: 'report_card' | 'letter';
}): Promise<{ sent: number; failed: number }> {
  const { kid, shirtNumber, kind } = opts;
  const rows = await db
    .select({
      sponsorEmail: sponsorships.sponsorEmail,
      sponsorName: sponsorships.sponsorName,
    })
    .from(sponsorships)
    .where(
      and(
        eq(sponsorships.status, 'Active'),
        or(
          eq(sponsorships.childId, kid.id),
          eq(sponsorships.childIdLegacy, kid.childId)
        )
      )
    );
  // One email per person. Someone with two sponsorships of this kid
  // got the same email twice before 2026-12-26.
  const sponsors = distinctRecipients(rows);

  if (sponsors.length === 0) return { sent: 0, failed: 0 };

  const childFirstName =
    kid.firstName ||
    (kid.displayName ? kid.displayName.split(' ')[0] : null) ||
    `kid #${shirtNumber}`;
  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';
  const childUrl = `${siteUrl}/children/${shirtNumber}`;
  const childUrlLabel = `beanumber.org/${shirtNumber}`;
  // Report cards and letters only render for a RECOGNIZED viewer
  // (sponsor or number-holder). A sponsor who clicks the bare kid
  // link from a phone that has no sponsor_session cookie lands on
  // the public view and sees nothing — which is exactly what this
  // email is accused of doing. Give them the magic-link door too.
  const signInUrl = `${siteUrl}/signin?n=${shirtNumber}&next=${encodeURIComponent(`/children/${shirtNumber}`)}`;

  const subject =
    kind === 'report_card'
      ? `${childFirstName}'s report card is up`
      : `A letter from ${childFirstName}`;
  const fromEmail = getEmailConfig().fromEmail;

  let sent = 0;
  let failed = 0;
  for (const sponsor of sponsors) {
    const email = sponsor.sponsorEmail;
    const name = sponsor.sponsorName || 'Friend';
    if (!email) continue;
    const firstName = name.split(/\s+/)[0] || 'Friend';

    const bodyLine =
      kind === 'report_card'
        ? `${childFirstName}'s report card just came in from the campus. It's on their page now — <a href="${childUrl}" style="color: #D4A843;">${childUrlLabel}</a>. If the page doesn't know you yet, <a href="${signInUrl}" style="color: #D4A843;">sign in here</a> and it drops you straight on it.`
        : `A handwritten letter from ${childFirstName} just came over from Omoro and is on their page — <a href="${childUrl}" style="color: #D4A843;">${childUrlLabel}</a>. If the page doesn't know you yet, <a href="${signInUrl}" style="color: #D4A843;">sign in here</a> and it drops you straight on it.`;

    try {
      const result = await sendEmail({
        to: { email, name },
        from: { email: fromEmail, name: 'Kevin at Be A Number' },
        subject,
        html: `
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>${bodyLine}</p>
          <p>Kevin</p>
        `,
      });
      if (result.success) sent++;
      else failed++;
    } catch {
      failed++;
    }
  }
  return { sent, failed };
}
