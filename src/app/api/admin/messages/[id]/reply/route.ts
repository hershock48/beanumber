/**
 * POST /api/admin/messages/[id]/reply
 *
 * The campus team records what the kid said after receiving a
 * delivered sponsor-to-kid note. Creates a new kid_messages row
 * with direction='kid_to_sponsor' and parent_message_id pointing
 * to the original. Sponsor gets an email; the reply becomes
 * visible on their /children/[N] view.
 *
 * Body:
 *   {
 *     bodyEn: string,             // English translation of the reply
 *                                 // (short — one to a few sentences,
 *                                 // supplied by Simon or the social
 *                                 // worker who reads what the kid wrote).
 *     bodyOriginal?: string,      // OPTIONAL — the kid's actual
 *                                 // language transcription. Stored in
 *                                 // body_translated for audit.
 *     imageUrl?: string,          // OPTIONAL — public URL of the
 *                                 // scanned handwritten reply photo,
 *                                 // uploaded via
 *                                 // POST /api/admin/messages/[id]/reply-photo
 *                                 // right before this call. Required
 *                                 // by the admin UI policy from 2026-07-08
 *                                 // for new replies; kept optional at
 *                                 // the API layer so legacy typed-only
 *                                 // replies can still be recorded.
 *     pictures?: string[],        // OPTIONAL: up to 3 pictures of the kid,
 *                                 // uploaded via .../kid-picture first.
 *     notifySponsor?: boolean,    // default true
 *   }
 *
 * Rules
 * ─────
 *   - Original message must exist and be direction='sponsor_to_kid'.
 *   - Original must have status='delivered' — a reply to something
 *     that hasn't been delivered doesn't make sense.
 *   - The original can only have ONE reply. Enforced at write time
 *     with a pre-check + a partial unique index at the DB layer.
 *   - bodyEn is required, 3–2000 chars after trim.
 *
 * Auth: admin cookie required (Simon or Kevin).
 *
 * Response:
 *   200 { ok: true, id, parentId, notifiedAt }
 *   400 { error }
 *   401 { error }
 *   404 { error: 'Original message not found.' }
 *   409 { error: '...' }
 */

import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, isNotNull, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { kidMessages, children, sponsorships } from '@/lib/db/schema';
import { listBatches, shirtNumbersForKid } from '@/lib/cycle';
import { getAdminRole } from '@/lib/admin-session';
import { sendEmail, sendKevinReplyAlert } from '@/lib/email';
import { sendPush, resolveMobileUserIdForEmail } from '@/lib/push/send';
import { stampHolderFirstLetterCycle } from '@/lib/penpal-cycle';
import { getEmailConfig } from '@/lib/env';
import { cleanKidPictures } from '@/lib/kid-pictures';

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';
const FROM_EMAIL =
  getEmailConfig().fromEmail;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_REPLY = 3;
const MAX_REPLY = 2000;

function escapeHtml(input: string | null | undefined): string {
  if (input == null) return '';
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const role = await getAdminRole();
  if (!role) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json(
      { error: 'Original message not found.' },
      { status: 404 }
    );
  }

  let body: {
    bodyEn?: string;
    bodyOriginal?: string;
    imageUrl?: string;
    pictures?: unknown;
    notifySponsor?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const pictures = cleanKidPictures(body.pictures);
  if (!pictures.ok) {
    return NextResponse.json({ error: pictures.error }, { status: 400 });
  }

  const bodyEn = (body.bodyEn ?? '').trim();
  const rawImageUrl = (body.imageUrl ?? '').trim() || null;

  // Translation is skippable when the kid wrote in English (older
  // kids sometimes do). The photo IS the letter; the caption is only
  // there for readability. Rule: bodyEn must be either empty OR at
  // least MIN_REPLY chars — no in-between (2-char stubs like "ok"
  // read as accidental submits). When bodyEn is empty we REQUIRE an
  // imageUrl, otherwise there'd be nothing for the sponsor to see.

  // If an image URL is supplied it must be a well-formed http(s) URL.
  // We don't require it to be a specific host — Supabase URLs come
  // back from our own upload endpoint and the caller is admin-gated —
  // but a broken URL now is a permanent broken image in the sponsor's
  // thread, so we reject obvious garbage. Cast to URL to validate;
  // any parse failure falls through as null with an error surface.
  let imageUrl: string | null = null;
  if (rawImageUrl) {
    try {
      const u = new URL(rawImageUrl);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') {
        throw new Error('bad protocol');
      }
      // Reject URLs with embedded credentials — browsers strip
      // creds on <img> fetches but the raw string persists in the
      // DB and could leak on any future export.
      if (u.username || u.password) {
        throw new Error('credentials in URL');
      }
      imageUrl = u.toString();
    } catch {
      return NextResponse.json(
        {
          error:
            'The reply photo URL looks malformed. Re-upload the photo and try again.',
        },
        { status: 400 }
      );
    }
  }
  if (bodyEn.length > 0 && bodyEn.length < MIN_REPLY) {
    return NextResponse.json(
      {
        error: `Reply is too short. Say a little more (${MIN_REPLY}+ characters) — or leave it blank if the kid wrote in English.`,
      },
      { status: 400 }
    );
  }
  if (bodyEn.length > MAX_REPLY) {
    return NextResponse.json(
      { error: `Reply is too long. Under ${MAX_REPLY} characters.` },
      { status: 400 }
    );
  }
  if (bodyEn.length === 0 && !imageUrl) {
    return NextResponse.json(
      {
        error:
          "A reply needs a scanned photo, a typed translation, or both — you can't record both blank.",
      },
      { status: 400 }
    );
  }

  // Load the parent + kid so we know who to email and what kid to
  // link the reply to.
  const parentRows = await db
    .select({
      id: kidMessages.id,
      direction: kidMessages.direction,
      status: kidMessages.status,
      // Existing timestamps needed for the JS-side coalesce in the
      // auto-flip below. Previously we used sql`COALESCE(...)` but
      // postgres.js chokes on Date objects inside raw sql``` templates
      // (2026-07-09: every reply since workflow v2 shipped has
      // silently failed the auto-flip with 'string argument must be
      // Buffer or ArrayBuffer, received Date'). Fetching the current
      // values and coalescing in JS sidesteps the driver's serializer
      // and keeps the update path simple.
      deliveredAt: kidMessages.deliveredAt,
      translatedAt: kidMessages.translatedAt,
      sponsorEmail: kidMessages.sponsorEmail,
      sponsorName: kidMessages.sponsorName,
      childId: kidMessages.childId,
      firstName: children.firstName,
      displayName: children.displayName,
      // childIdLegacy needed for the sponsorship channel-tag lookup
      // below — some legacy sponsorship rows are joined via the legacy
      // string id rather than the uuid. Matching the same OR pattern
      // /api/sponsor/notes uses avoids a bogus "Co-sponsor" tag for a
      // shirt-holder whose row only has childIdLegacy populated.
      childIdLegacy: children.childId,
      shirtNumber: children.shirtNumber,
    })
    .from(kidMessages)
    .leftJoin(children, eq(children.id, kidMessages.childId))
    .where(eq(kidMessages.id, id))
    .limit(1);
  const parent = parentRows[0];
  if (!parent) {
    return NextResponse.json(
      { error: 'Original message not found.' },
      { status: 404 }
    );
  }
  if (parent.direction !== 'sponsor_to_kid') {
    return NextResponse.json(
      { error: "You can only reply to a sponsor's note, not another reply." },
      { status: 409 }
    );
  }
  // Reply is now allowed regardless of parent status (2026-07-08
  // workflow v2). Simon's original flow required manually clicking
  // Save Translation → Mark Delivered → Reply. Kevin simplified to
  // a single Reply button that opens the scan upload immediately —
  // recording the reply IS the signal that the parent was delivered.
  // We auto-flip the parent to 'delivered' below on successful reply
  // insert, so the queue view still shows the correct final state
  // and the sponsor-side thread renders identically.
  if (parent.status === 'declined') {
    // The one exception: declined notes were never delivered by
    // policy (Simon/Kevin flagged them as inappropriate), so a
    // reply against a declined parent is a workflow error.
    return NextResponse.json(
      {
        error:
          "This note was declined — no reply can be recorded against a declined note.",
      },
      { status: 409 }
    );
  }
  if (parent.status === 'awaiting_kevin') {
    // Kevin approval layer (2026-07-10). A reply implies delivery
    // to the kid, which requires Kevin's greenlight on the parent
    // first. Without this gate, Simon could reply-and-ship an
    // awaiting_kevin parent, the auto-flip would set the parent to
    // 'delivered', Kevin's approval step would be silently bypassed,
    // and the campus alert (sendSimonNoteAlert) would never fire
    // for the note Kevin never saw.
    return NextResponse.json(
      {
        error:
          "Kevin needs to approve this note before a reply can be recorded.",
      },
      { status: 409 }
    );
  }

  // Enforce one reply per parent. Belt-and-suspenders: the app-layer
  // pre-check here + a future partial unique index (deferred; the
  // check-then-insert race is negligible at admin-team scale of two
  // humans working on the same queue).
  const existingReplies = await db
    .select({ id: kidMessages.id })
    .from(kidMessages)
    .where(
      and(
        eq(kidMessages.parentMessageId, id),
        eq(kidMessages.direction, 'kid_to_sponsor')
      )
    )
    .limit(1);
  if (existingReplies.length > 0) {
    return NextResponse.json(
      {
        error:
          "This note already has a reply on file. Edit it there instead of adding a second.",
      },
      { status: 409 }
    );
  }

  const now = new Date();
  const bodyOriginal = (body.bodyOriginal ?? '').trim() || null;

  // The reply is a new kid_messages row that carries the same
  // sponsor + child pair as its parent. Status is 'delivered' from
  // the moment it's recorded — the campus IS the delivery point for
  // the kid's words, and there's no additional workflow.
  //
  // Belt-and-suspenders on the one-reply-per-parent invariant:
  //   1. Pre-check above rejects the obvious case (409).
  //   2. Partial unique index kid_messages_one_reply_per_parent_idx
  //      catches two-admins-clicking-simultaneously race conditions
  //      that slip past the pre-check. Postgres returns 23505 and
  //      we surface it as the same 409.
  let inserted;
  try {
    inserted = await db
      .insert(kidMessages)
      .values({
        sponsorEmail: parent.sponsorEmail,
        sponsorName: parent.sponsorName,
        childId: parent.childId,
        parentMessageId: parent.id,
        direction: 'kid_to_sponsor',
        bodyEn,
        bodyTranslated: bodyOriginal,
        status: 'delivered',
        deliveredAt: now,
        // Scanned handwritten reply photo (2026-07-08 workflow).
        // Null on typed-only replies.
        replyImageUrl: imageUrl,
        replyImageUploadedAt: imageUrl ? now : null,
        // Pictures of the kid that go with the letter (2026-12-17).
        attachments:
          pictures.pictures.length > 0
            ? pictures.pictures.map(url => ({ url, uploadedAt: now.toISOString() }))
            : null,
      })
      .returning({ id: kidMessages.id });

    // Workflow v2 (2026-07-08): recording the reply IS the delivery
    // signal for the parent. Auto-flip the parent to 'delivered' if
    // it wasn't already. Skip the update when already delivered so
    // we don't overwrite the original deliveredAt timestamp. Silent
    // — no separate email to the sponsor since the reply email
    // itself covers "your note reached the campus, here's what came
    // back."
    if (parent.status !== 'delivered') {
      try {
        // JS-side coalesce (2026-07-09). The previous version used
        // sql`COALESCE(delivered_at, ${now})` which postgres.js
        // silently rejected with 'string argument must be Buffer or
        // ArrayBuffer, received Date' — every reply since v2 shipped
        // was silent-failing the flip and getting caught by the
        // read-side reconciler in admin/messages/page.tsx. Kevin
        // finally got a Reply-saved-but-parent-stuck alert email
        // proving it, exposing the exact error string.
        //
        // JS-side coalesce sidesteps the driver's serializer entirely:
        // we already selected parent.deliveredAt above so we can
        // preserve whatever was there. Small race window relative to
        // a concurrent Mark-Delivered PATCH is fine — the worst case
        // is the deliveredAt shifts by a few ms to `now`.
        await db
          .update(kidMessages)
          .set({
            status: 'delivered',
            deliveredAt: parent.deliveredAt ?? now,
            translatedAt: parent.translatedAt ?? now,
          })
          .where(eq(kidMessages.id, parent.id));

        // Included-letter cycle stamp (2026-07-10). Auto-flip is one of
        // the two paths that transitions the parent to 'delivered' —
        // the other is the /admin/messages PATCH deliver action which
        // stamps there. Idempotent (helper uses COALESCE) so hitting
        // both paths on one message is safe.
        if (parent.childId) {
          await stampHolderFirstLetterCycle({
            sponsorEmail: parent.sponsorEmail,
            childRecordId: parent.childId,
            now,
          });
        }
      } catch (updErr) {
        // Non-fatal for the reply itself — the row is already saved
        // and the sponsor will still get the reply email — but leaves
        // the parent in a stuck state that we need to hand-reconcile.
        // Ping Kevin so it's visible instead of silent-console noise.
        console.warn(
          '[messages/reply] parent auto-deliver flip failed (non-fatal):',
          updErr instanceof Error ? updErr.message : String(updErr)
        );
        try {
          const alertTo =
            process.env.KEVIN_ALERT_EMAIL || 'kevin@beanumber.org';
          await sendEmail({
            to: { email: alertTo, name: 'Kevin' },
            from: { email: FROM_EMAIL, name: 'Be A Number Admin' },
            subject: `[BAN] Reply saved but parent stuck — reconcile message ${parent.id.slice(0, 8)}`,
            html: `
              <p>Simon (or an admin) uploaded a kid reply successfully,
              but the parent note's status auto-flip to
              <code>delivered</code> failed. The reply is saved and
              the sponsor was emailed. The parent needs a manual
              status bump so the queue view stays accurate.</p>
              <p><strong>Parent id:</strong> ${escapeHtml(parent.id)}<br>
              <strong>Kid:</strong> ${escapeHtml(parent.firstName || '?')} (#${parent.shirtNumber ?? '?'})<br>
              <strong>Sponsor:</strong> ${escapeHtml(parent.sponsorEmail)}<br>
              <strong>Reply id:</strong> ${escapeHtml(inserted[0].id)}<br>
              <strong>Update error:</strong> <code>${escapeHtml(
                (updErr instanceof Error ? updErr.message : String(updErr)).slice(
                  0,
                  300
                )
              )}</code></p>
              <p><a href="${SITE_URL}/admin/messages">Open admin queue</a></p>
            `,
          });
        } catch (alertErr) {
          console.warn(
            '[messages/reply] Kevin alert for stuck-parent also failed:',
            alertErr instanceof Error
              ? alertErr.message.slice(0, 200)
              : String(alertErr).slice(0, 200)
          );
        }
      }
    }
  } catch (err: unknown) {
    const pgCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (pgCode === '23505') {
      return NextResponse.json(
        {
          error:
            'This note already has a reply on file. Edit it there instead of adding a second.',
        },
        { status: 409 }
      );
    }
    throw err;
  }

  const shouldNotify = body.notifySponsor !== false;
  let notifiedAt: Date | null = null;
  if (shouldNotify) {
    try {
      const firstNamePlain = parent.firstName || 'your kid';
      const firstNameSafe = escapeHtml(firstNamePlain);
      // Land the sponsor on THEIR number for this kid, not the kid's
      // roster number. Numbers cycle: Sunday is #28 on the roster, but
      // the sponsor who bought #230 is recognized on /children/230
      // (claimed_shirt_number match) and may not be on /children/28 if
      // their row only carries the claimed number. Sending them to #28
      // showed a page that didn't know them (Ashley, 2026-10-23). So:
      // every number that resolves to this kid across the batches,
      // intersected with the numbers this email has claimed; fall back
      // to the roster number, then /me.
      let landingNumber: number | null = parent.shirtNumber ?? null;
      try {
        const batches = await listBatches();
        const numbersForKid = new Set<number>(
          parent.childIdLegacy
            ? shirtNumbersForKid(parent.childIdLegacy, batches).map(x => x.shirtNumber)
            : []
        );
        if (parent.shirtNumber) numbersForKid.add(parent.shirtNumber);
        const owned = await db
          .select({ claimed: sponsorships.claimedShirtNumber })
          .from(sponsorships)
          .where(
            and(
              sql`lower(${sponsorships.sponsorEmail}) = lower(${parent.sponsorEmail})`,
              or(eq(sponsorships.status, 'Active'), eq(sponsorships.status, 'Holder')),
              isNotNull(sponsorships.claimedShirtNumber)
            )
          )
          .orderBy(desc(sponsorships.createdAt));
        const own = owned
          .map(r => r.claimed)
          .find((n): n is number => typeof n === 'number' && numbersForKid.has(n));
        if (own) landingNumber = own;
      } catch {
        // Cycle lookup is best-effort; the roster number still works
        // for every sponsorship whose row carries the child link.
      }
      // Deep-link the email button to the reply card itself via the
      // #note-<id> anchor rendered on every NotesThread entry. The
      // browser scrolls straight to the letter (with scroll-margin-top
      // headroom) so the sponsor lands on the payoff instead of the
      // top of the kid page. Fallback to /me for legacy sponsorships
      // without a shirt number stays intact.
      const kidPageUrl = landingNumber
        ? `${SITE_URL}/children/${landingNumber}#note-${inserted[0].id}`
        : `${SITE_URL}/me`;
      const firstWordOfName = parent.sponsorName?.trim().split(/\s+/)[0];
      const greeting = firstWordOfName
        ? `Hey ${escapeHtml(firstWordOfName)},`
        : 'Hey,';
      // Teaser only — no body preview. The reply itself lives on the
      // site so sponsors have to click through to read it. Keeps the
      // emotional pull ("[Kid] wrote you back") without giving away
      // the moment in Gmail, and gets them back to /children/[N]
      // where the whole thread + kid page context sits.
      const sent = await sendEmail({
        to: { email: parent.sponsorEmail },
        from: { email: FROM_EMAIL, name: 'Kevin at Be A Number' },
        subject: `A penpal letter from ${firstNamePlain}.`,
        html: wrap(`
          <p>${greeting}</p>
          <p>Your penpal ${firstNameSafe} sat down at the campus this week and wrote you a reply. It&rsquo;s waiting for you on their page.</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${kidPageUrl}" style="display: inline-block; background: #D4A843; color: #0d0d0d; font-weight: bold; text-decoration: none; padding: 14px 32px; font-size: 15px; letter-spacing: 0.05em;">
              Read ${firstNameSafe}&rsquo;s penpal letter
            </a>
          </p>
          <p>Write your penpal back whenever you want.</p>
          <p>Kevin</p>
        `),
      });
      // sendEmail reports a failed send instead of throwing.
      if (!sent.success) throw new Error(sent.error || 'send failed');
      // Stamp the reply row so the admin queue knows the notification
      // actually went out. Non-fatal on failure — we already sent the
      // email, we just couldn't record the timestamp. Queue will show
      // "Email pending — resend?" until this gets set.
      notifiedAt = new Date();
      try {
        await db
          .update(kidMessages)
          .set({ sponsorNotifiedAt: notifiedAt })
          .where(eq(kidMessages.id, inserted[0].id));
      } catch (stampErr) {
        console.warn(
          '[messages/reply] sponsor_notified_at stamp failed (non-fatal):',
          stampErr instanceof Error ? stampErr.message : String(stampErr)
        );
      }
    } catch (err) {
      console.warn(
        '[messages/reply] sponsor notification failed (non-fatal):',
        err instanceof Error ? err.message : String(err)
      );
    }

    // Push notification — best-effort, mirrors the email. If the
    // sponsor has the app installed and permissions granted, they
    // get the "[Kid] wrote you back" tap-to-open card.
    try {
      const sponsorUserId = await resolveMobileUserIdForEmail(
        parent.sponsorEmail
      );
      if (sponsorUserId) {
        // notePreview drives the push body's teaser line. When Simon
        // skipped translation because the kid wrote in English, fall
        // back to a neutral "letter waiting" line — an empty preview
        // reads as broken.
        await sendPush({
          kind: 'kidReplied',
          kidId: parent.childId,
          sponsorUserId,
          notePreview:
            bodyEn.length > 0
              ? bodyEn
              : `${parent.firstName ?? 'Your penpal'} wrote you a letter.`,
        });
      }
    } catch (err) {
      console.warn(
        '[messages/reply] push notification failed (non-fatal):',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // Kevin's copy — fires regardless of the sponsor notifyFlag because
  // Kevin's admin awareness of the reply is independent of whether
  // the sponsor was emailed. Fully non-fatal: any failure here just
  // gets logged and swallowed so a Gmail blip doesn't take down the
  // admin reply POST.
  try {
    // Look up whether the sponsor holds THIS kid's shirt so the alert
    // can render the same "Holds #N" vs "Co-sponsor" tag as the initial
    // note-alert email. childRevealedAt is set only when the sponsor
    // claimed via Hold-to-Meet. Non-fatal — if the lookup errors, we
    // treat it as "we don't know" and fall through as co-sponsor.
    let sponsorHoldsShirt = false;
    try {
      // Match either uuid childId OR legacy childIdLegacy so shirt-
      // holder sponsorships whose row uses only the legacy id
      // (a real historical shape) also resolve. Order by
      // childRevealedAt DESC nulls last so if the sponsor has both a
      // shirt-linked row AND a co-sponsor row for the same kid, the
      // shirt-linked one wins the tag.
      const spRows = await db
        .select({ childRevealedAt: sponsorships.childRevealedAt })
        .from(sponsorships)
        .where(
          and(
            sql`lower(${sponsorships.sponsorEmail}) = lower(${parent.sponsorEmail})`,
            or(
              eq(sponsorships.childId, parent.childId),
              parent.childIdLegacy
                ? eq(sponsorships.childIdLegacy, parent.childIdLegacy)
                : sql`false`
            )
          )
        )
        .orderBy(desc(sponsorships.childRevealedAt))
        .limit(1);
      sponsorHoldsShirt = !!spRows[0]?.childRevealedAt;
    } catch {
      // Fall through with sponsorHoldsShirt=false.
    }
    await sendKevinReplyAlert({
      replyId: inserted[0].id,
      parentMessageId: parent.id,
      sponsorEmail: parent.sponsorEmail,
      sponsorName: parent.sponsorName,
      kidFirstName: parent.firstName || 'the kid',
      kidDisplayName: parent.displayName || parent.firstName || 'the kid',
      shirtNumber: parent.shirtNumber ?? null,
      sponsorHoldsShirt,
      // Empty when Simon skipped translation (kid wrote in English).
      // Fall back so Kevin's inbox alert doesn't render a blank quote
      // block.
      replyBodyEn:
        bodyEn.length > 0
          ? bodyEn
          : `(Photo-only reply — the kid wrote in English. See the scan on the site.)`,
    });
  } catch (err) {
    console.warn(
      '[messages/reply] Kevin alert failed (non-fatal):',
      err instanceof Error ? err.message : String(err)
    );
  }

  return NextResponse.json({
    ok: true,
    id: inserted[0].id,
    parentId: parent.id,
    // So the queue says "emailed" right away and nobody sends it twice.
    notifiedAt: notifiedAt?.toISOString() ?? null,
  });
}

function wrap(inner: string): string {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">
${inner}
<hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">
<p style="font-size: 12px; color: #999; line-height: 1.5;">
  Be A Number, International<br>
  <a href="${SITE_URL}" style="color: #D4A843;">beanumber.org</a>
</p>
</body></html>`;
}
