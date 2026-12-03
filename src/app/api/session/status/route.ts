/**
 * GET /api/session/status — tiny cookie-presence check.
 *
 * Returns { signedIn: boolean } based on whether the viewer has a
 * valid (non-expired) sponsor_session cookie. Used by the nav so
 * client-component pages (HomePageContent, ShirtsPageContent, the
 * rep dashboard) can render the correct auth slot.
 *
 * Doesn't reveal the email, sponsor code, or any other session
 * contents — just a boolean. The cookie itself is httpOnly, so the
 * client can't read it directly; this endpoint is the read path.
 */

import { NextResponse } from 'next/server';
import { readSponsorSession } from '@/lib/sponsor-session';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await readSponsorSession();
  return NextResponse.json({ signedIn: session !== null });
}
