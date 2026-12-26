/**
 * POST /api/admin/numbers/release — free a shirt number from a hold
 * that's wrong, so the person who really has the shirt can claim it.
 *
 * Body: { sponsorshipId: string, number: number }
 *
 * Kevin, 2026-12-04: "the worst case is that someone gets the wrong
 * number, goes to change it and then can't." This is the button that
 * makes "change it" possible without a developer.
 *
 * Releasing deletes nothing. The row stays, with no number and no kid:
 * the same state as a shirt buyer who hasn't claimed yet, so that
 * person's next claim binds to it (lib/claim-number). The kid it
 * pointed to is kept in previous_child_ids, and an audit_log row
 * ('number_release') records who held what.
 *
 * Kevin never picks a kid for anyone here (CLAUDE.md non-negotiable 1):
 * this only removes a hold. The right person claims the number
 * themselves. Rows paying $25 a month are refused (lib/number-status
 * isReleasable): moving one changes who they sponsor.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminAuth } from '@/lib/auth';
import { getAdminRole } from '@/lib/admin-session';
import { isReleasable, lookupNumber } from '@/lib/number-status';
import { releaseNumberHold } from '@/lib/number-release';
import { findStayForNumber } from '@/lib/db/queries';

export async function POST(request: NextRequest) {
  try {
    requireAdminAuth(request);
  } catch {
    return NextResponse.json({ error: 'Admin authentication required' }, { status: 401 });
  }
  // Same gate as the page: the campus login never changes who holds a number.
  if ((await getAdminRole()) === 'simon') {
    return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  }

  let body: { sponsorshipId?: unknown; number?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  const id = typeof body.sponsorshipId === 'string' ? body.sponsorshipId : '';
  const n = typeof body.number === 'number' ? body.number : Number(body.number);
  if (!id || !Number.isInteger(n) || n < 1) {
    return NextResponse.json({ error: 'sponsorshipId and number are required' }, { status: 400 });
  }

  // Only a row that holds THIS number, read fresh, can be released.
  const lookup = await lookupNumber(n);
  const hold = lookup.holds.find(h => h.sponsorshipId === id);
  if (!hold) {
    return NextResponse.json(
      { error: `That person doesn't hold #${n} anymore. Reload the page.` },
      { status: 409 }
    );
  }
  if (!isReleasable(hold)) {
    return NextResponse.json(
      {
        error: `${hold.email} pays $${hold.monthlyAmount} a month for this kid. Moving them changes who they sponsor, so that one is done by hand.`,
      },
      { status: 409 }
    );
  }

  // A Stay that came with the shirt pays for this number on a row with
  // no kid on it (src/lib/stay-for-number.ts). The hold itself reads
  // $0, so the check above lets it through, and releasing it would
  // take the number from someone who pays every month.
  try {
    const stay = await findStayForNumber(hold.email, n);
    if (stay) {
      return NextResponse.json(
        {
          error: `${hold.email} pays $${Number(stay.monthlyAmount ?? 0)} a month for this kid, on the monthly that came with their shirt. Moving them changes who they sponsor, so that one is done by hand.`,
        },
        { status: 409 }
      );
    }
  } catch (err) {
    console.warn('[admin/numbers/release] Stay look failed, releasing as before:', err);
  }

  const row = await releaseNumberHold({
    sponsorshipId: id,
    number: n,
    email: hold.email,
    status: hold.status,
    actor: 'admin',
  });
  if (!row) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, released: { number: n, email: hold.email } });
}
