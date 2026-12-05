/**
 * GET /api/children/[number]
 *
 * Returns a single kid by shirt number as JSON. Mobile app calls
 * this when the sponsor types a number on the home screen. The
 * existing web-side server-rendered /children/[number]/page.tsx
 * stays as it is — this is a new additive endpoint that surfaces
 * the same data over JSON for non-Next.js clients.
 *
 * Public endpoint. Same fields the public profile page renders;
 * sponsor-gated fields (report cards, letters, billing) are NOT
 * included — those require an authenticated session and live on
 * the sponsor portal endpoint.
 *
 * Returns 200 with kid JSON, 404 if no kid matches that shirt
 * number, 500 on Postgres errors. Reserved-for-auction numbers
 * return 200 with `{ reserved: true }` so the client can render
 * the right state without a second API call.
 *
 * Mirrors the cycle-math fallback in /api/children?number=N: cycle
 * shirts (e.g. #67, #100) resolve to their canonical kid so this
 * endpoint and the kid page agree on what shirt #N means.
 */

import { NextResponse } from 'next/server';
import type { Child } from '@/lib/db/schema';
import { resolveShirtNumberForClaim } from '@/lib/claim-resolve';
import { getNumberLock } from '@/lib/number-lock';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function computeAge(dateOfBirth?: string | null): number | undefined {
  if (!dateOfBirth) return undefined;
  const birth = new Date(dateOfBirth);
  if (isNaN(birth.getTime())) return undefined;
  const today = new Date();
  let years = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    years -= 1;
  }
  return years >= 0 ? years : undefined;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ number: string }> }
) {
  const { number } = await context.params;
  const shirtNumber = parseInt(number, 10);
  if (isNaN(shirtNumber) || shirtNumber <= 0) {
    return NextResponse.json(
      { error: 'Invalid shirt number' },
      { status: 400 }
    );
  }

  // A number not yet out shows no kid (src/lib/number-lock.ts).
  if ((await getNumberLock(shirtNumber)).state !== 'open') {
    return NextResponse.json({ error: 'Child not found', locked: true }, { status: 404 });
  }

  try {
    // Same lookup as the kid page and the sign-in claim: canonical
    // numbers read their own row, cycle numbers go through the Batches
    // table. This used to read the hardcoded era formula, which drifts
    // from Batches past #181 (Batch 3 skips position 31), returns
    // nothing past #300, and missed one-off moves like #231 to
    // Jochebed (2026-12-03).
    const identity = await resolveShirtNumberForClaim(shirtNumber);
    const child: Child | null = !identity
      ? null
      : identity.childUuid
        ? identity.canonicalRow
        : {
            // Synthesize a row that carries the cycle shirt number as
            // identity. The kid is the canonical kid; we just project
            // the typed-in shirt number onto it.
            ...identity.canonicalRow,
            shirtNumber,
            childId: identity.childIdLegacy,
          };

    if (!child) {
      return NextResponse.json(
        { error: 'No kid found for that number' },
        { status: 404 }
      );
    }

    // Reserved-for-auction short circuit. The kid record exists to
    // hold the number; we don't have a profile to surface.
    if (child.reservedForAuction) {
      return NextResponse.json({
        reserved: true,
        shirt_number: shirtNumber,
      });
    }

    return NextResponse.json({
      reserved: false,
      record_id: child.id,
      child_id: child.childId || '',
      display_name:
        child.displayName ||
        `${child.firstName || 'Child'} ${child.lastInitial || ''}`.trim(),
      first_name: child.firstName || 'Child',
      last_initial: child.lastInitial ?? undefined,
      age: computeAge(child.dateOfBirth),
      grade_class: child.gradeClass ?? undefined,
      shirt_number:
        typeof child.shirtNumber === 'number' ? child.shirtNumber : shirtNumber,
      photo_url: child.profilePhotoUrl ?? undefined,
      photo_urls: child.profilePhotoUrl ? [child.profilePhotoUrl] : [],
      home_village: child.homeVillage ?? undefined,
      family_context: child.familyContext ?? undefined,
      loves: child.loves ?? undefined,
      child_quote: child.childQuote ?? undefined,
      teacher_name: child.teacherName ?? undefined,
      teacher_quote: child.teacherQuote ?? undefined,
      name_meaning: child.nameMeaning ?? undefined,
      notes: child.notes ?? undefined,
      student_of_month: child.studentOfMonth ?? undefined,
      student_of_month_reason: child.studentOfMonthReason ?? undefined,
      departed_at: child.departedAt
        ? new Date(child.departedAt).toISOString()
        : undefined,
      departure_note: child.departureNote ?? undefined,
    });
  } catch (error) {
    console.error('[api/children/N] Error', {
      shirtNumber,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: 'Failed to fetch kid' },
      { status: 500 }
    );
  }
}
