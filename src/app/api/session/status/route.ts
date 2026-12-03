/**
 * GET /api/session/status — tiny cookie-presence check.
 *
 * Returns { signedIn, monthlySponsor } based on whether the viewer has
 * a valid (non-expired) sponsor_session cookie, and whether that email
 * pays a monthly sponsorship today. Used by the nav so client-component
 * pages (HomePageContent, ShirtsPageContent, the rep dashboard) can
 * render the correct auth slot, and by the cart to show sponsors free
 * shipping (src/lib/shipping.ts).
 *
 * Doesn't reveal the email, sponsor code, or any other session
 * contents — just two booleans. The cookie itself is httpOnly, so the
 * client can't read it directly; this endpoint is the read path.
 */

import { NextResponse } from 'next/server';
import { readSponsorSession } from '@/lib/sponsor-session';
import { isActiveMonthlySponsor } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await readSponsorSession();
  let monthlySponsor = false;
  if (session?.email) {
    try {
      monthlySponsor = await isActiveMonthlySponsor(session.email);
    } catch (err) {
      // The nav only needs signedIn; never fail it over this lookup.
      console.error('[session/status] sponsor lookup failed', err);
    }
  }
  return NextResponse.json({ signedIn: session !== null, monthlySponsor });
}
