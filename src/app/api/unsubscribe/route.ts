/**
 * Unsubscribe endpoint
 *
 * GET /api/unsubscribe?email=X&token=T  — shows a page with one
 *                                          Unsubscribe button. Opening
 *                                          the link changes nothing.
 * POST /api/unsubscribe                 — does the unsubscribe. Two
 *                                          callers: that button (answers
 *                                          with a page), and the RFC 8058
 *                                          one-click target Gmail / Outlook
 *                                          call when someone presses the
 *                                          inbox's own "unsubscribe"
 *                                          (answers with JSON). Accepts
 *                                          the email+token pair in the
 *                                          query string OR the
 *                                          x-www-form-urlencoded body.
 *
 * Why GET only asks (2026-12-09): company mail filters and link
 * previewers open every link in an email before the person sees it.
 * When opening the link was enough, one of those could take someone
 * off our emails for good without them knowing. A filter does not
 * press buttons, so the press is the proof a person meant it. The
 * mail apps' own button is a POST and was never affected.
 *
 * The POST is idempotent: pressing twice doesn't throw and doesn't
 * re-flip the flag on someone who's already out.
 */

import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { verifyUnsubscribeToken } from '@/lib/unsubscribe-token';
import { getDonorByEmail } from '@/lib/db/queries';
import { upsertDonorByEmail } from '@/lib/db/mutations';
import { recordUnsubscribe } from '@/lib/unsubscribes';

/**
 * Do the actual work: verify the signature, look up the donor, flip the bit.
 * Returns a short status string the wrapping handlers can map to HTML/JSON.
 */
async function processUnsubscribe(
  rawEmail: string,
  rawToken: string
): Promise<'ok' | 'already' | 'not-found' | 'invalid'> {
  const email = rawEmail.trim().toLowerCase();
  const token = rawToken.trim();

  if (!email || !token) return 'invalid';
  if (!verifyUnsubscribeToken(email, token)) return 'invalid';

  // The record that sticks. communication_opt_in can't carry it: the
  // Stripe webhook defaults it to false, so "never asked" and
  // "unsubscribed" look the same, and most people land on 'already'
  // below without anything being written. Every valid unsubscribe
  // leaves one audit_log row (table_name 'unsubscribe'), and sends
  // that must honor it check there (the Christmas 2026 email first).
  // If it cannot be written, this throws and the person is told it did
  // not work. Saying "Unsubscribed" with nothing on record would be a
  // promise the next send breaks.
  await recordUnsubscribe(email);

  const donor = await getDonorByEmail(email);
  if (!donor) {
    // Signature was valid but we have no donor record on file. Treat as
    // success from the user's perspective — they wanted to unsubscribe and
    // we have nothing to send them anyway. Log so we can audit if needed.
    logger.info('Unsubscribe: signature valid but no donor record', {
      email: logger.maskEmail(email),
    });
    return 'not-found';
  }

  if (donor.communicationOptIn === false) {
    return 'already';
  }

  await upsertDonorByEmail({
    email: donor.email,
    communicationOptIn: false,
  });
  logger.info('Donor unsubscribed via one-click link', {
    donorId: donor.id,
    email: logger.maskEmail(email),
  });
  return 'ok';
}

// ============================================================================
// GET — human-facing confirmation page
// ============================================================================

function renderHtmlPage(
  body: string,
  status: 'success' | 'error' = 'success',
  opts: { httpStatus?: number; undoNote?: boolean } = {}
): NextResponse {
  // Inlined CSS so we don't depend on the main stylesheet (this page has to
  // be viewable even if someone clicks the unsub link long after a site
  // redesign). Palette matches the BAN brand colors.
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Unsubscribe · Be A Number</title>
<style>
  body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; background:#FFF8F0; color:#0d0d0d; }
  .wrap { max-width: 560px; margin: 10vh auto; padding: 40px 24px; background:#fff; border:1px solid #e8e0d4; border-radius: 12px; box-shadow: 0 2px 16px rgba(0,0,0,0.04); }
  h1 { font-size: 22px; margin: 0 0 16px; }
  p  { line-height: 1.55; margin: 0 0 14px; color:#333; font-size:15px; }
  .muted { color:#666; font-size:13px; }
  .brand { font-size:12px; letter-spacing:0.2em; text-transform:uppercase; color:#D4A843; margin-bottom:24px; font-weight:700; }
  a { color:#0d0d0d; }
  .error h1 { color:#7a1d1d; }
  button { font: inherit; font-weight:700; font-size:15px; background:#0d0d0d; color:#fff; border:0; border-radius:8px; padding:14px 28px; cursor:pointer; margin: 6px 0 20px; }
</style>
</head>
<body>
  <div class="wrap ${status === 'error' ? 'error' : ''}">
    <div class="brand">Be A Number</div>
    ${body}
    ${opts.undoNote === false ? '' : `<p class="muted">If you didn't mean to unsubscribe, email <a href="mailto:kevin@beanumber.org">kevin@beanumber.org</a> and we'll turn it back on.</p>`}
  </div>
</body>
</html>`;

  return new NextResponse(html, {
    status: opts.httpStatus ?? (status === 'success' ? 200 : 400),
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

const INVALID_LINK_PAGE = `<h1>That unsubscribe link isn't valid.</h1>
         <p>It might be truncated, expired, or copy-pasted incompletely. If you're trying to unsubscribe, reply to any newsletter email from us and we'll remove you manually.</p>`;

const FAILED_PAGE = `<h1>Something went wrong.</h1>
       <p>We couldn't process the unsubscribe right now. Please try again in a minute, or email <a href="mailto:kevin@beanumber.org">kevin@beanumber.org</a>.</p>`;

/** Marks a POST as the button on our own page, so it is answered with a page and not JSON. */
const FROM_PAGE_FIELD = 'from_page';

/** The page a person lands on from the link in an email. It asks, and the button does it. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  const email = (searchParams.get('email') || '').trim().toLowerCase();
  const token = (searchParams.get('token') || '').trim();

  let valid = false;
  try {
    valid = !!email && !!token && verifyUnsubscribeToken(email, token);
  } catch (error) {
    logger.error('Unsubscribe GET failed', error as Error, { email: logger.maskEmail(email) });
    return renderHtmlPage(FAILED_PAGE, 'error', { httpStatus: 500, undoNote: false });
  }
  if (!valid) return renderHtmlPage(INVALID_LINK_PAGE, 'error', { undoNote: false });

  const action = `/api/unsubscribe?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`;
  return renderHtmlPage(
    `<h1>Stop our emails to ${escapeHtml(email)}?</h1>
     <form method="post" action="${escapeHtml(action)}">
       <input type="hidden" name="${FROM_PAGE_FIELD}" value="1" />
       <button type="submit">Unsubscribe</button>
     </form>
     <p class="muted">Sponsorship receipts and sign-in links still come through.</p>`,
    'success',
    { undoNote: false }
  );
}

async function answerThePage(email: string, token: string): Promise<NextResponse> {
  try {
    const result = await processUnsubscribe(email, token);

    if (result === 'invalid') return renderHtmlPage(INVALID_LINK_PAGE, 'error', { undoNote: false });

    if (result === 'already') {
      return renderHtmlPage(
        `<h1>You're already unsubscribed.</h1>
         <p>No further newsletters will be sent to <strong>${escapeHtml(email.trim().toLowerCase())}</strong>.</p>`
      );
    }

    // 'ok' and 'not-found' both present as success to the user.
    return renderHtmlPage(
      `<h1>Unsubscribed.</h1>
       <p>We won't send any more marketing emails to <strong>${escapeHtml(email.trim().toLowerCase())}</strong>.</p>
       <p>Transactional messages (sponsorship receipts, reveal notifications, and sign-in links) will still come through, because those aren't marketing. If you want those off too, reply to this email.</p>`
    );
  } catch (error) {
    logger.error('Unsubscribe from the page failed', error as Error, {
      email: logger.maskEmail(email),
    });
    return renderHtmlPage(FAILED_PAGE, 'error', { httpStatus: 500, undoNote: false });
  }
}

// ============================================================================
// POST — our page's button, and the RFC 8058 one-click target
// ============================================================================

export async function POST(request: NextRequest): Promise<NextResponse> {
  // Mail providers send the unsub either as query string or form body. Accept
  // both. Body is typically empty when triggered by the inbox button.
  const { searchParams } = new URL(request.url);
  let email = searchParams.get('email') || '';
  let token = searchParams.get('token') || '';
  let fromPage = false;

  // Always read the body: the page's button says who it is there.
  try {
    // Cast through unknown — Next.js's FormData typing has diverged
    // between web and Node lib definitions in newer TS versions.
    // The .get() method is present at runtime; the cast just quiets
    // the compiler.
    const formData = (await request.formData()) as unknown as {
      get(k: string): string | null;
    };
    email = email || String(formData.get('email') || '');
    token = token || String(formData.get('token') || '');
    fromPage = String(formData.get(FROM_PAGE_FIELD) || '') === '1';
  } catch {
    // Body wasn't form-encoded; fall through with whatever we had.
  }

  if (fromPage) return answerThePage(email, token);

  try {
    const result = await processUnsubscribe(email, token);
    if (result === 'invalid') {
      return NextResponse.json(
        { success: false, error: 'Invalid unsubscribe token' },
        { status: 400 }
      );
    }
    // 200 for ok / already / not-found — all idempotent successes.
    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error('Unsubscribe POST failed', error as Error, {
      email: logger.maskEmail(email),
    });
    return NextResponse.json(
      { success: false, error: 'Internal error' },
      { status: 500 }
    );
  }
}

// ============================================================================
// Helpers
// ============================================================================

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
