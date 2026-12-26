/**
 * GET /api/mobile/v1/kids/[shirtNumber]
 *
 * Full kid detail for the mobile kid page + reveal screen. Base
 * fields + structured bio + viewer role + per-viewer access flags in
 * one round-trip so the RN screens render without dependent fetches.
 *
 * Resolution goes through the SAME resolver the claim flow uses
 * (src/lib/claim-resolve.ts): canonical numbers (≤53) hit their real
 * children row; cycle numbers (54+) resolve through the Batches table
 * with the hardcoded era math as safety net. Mobile and web can't
 * drift on which kid a number belongs to.
 *
 * Viewer role is PER-NUMBER first: a claimed_shirt_number match on
 * any of the viewer's emails (provider + linked — see
 * src/lib/mobile-viewer.ts) makes them the holder/sponsor of THIS
 * number, which is what gates correspondence. Child-identity matching
 * is the fallback for rows claimed before the per-number backfill.
 *
 * Auth: mobile bearer. Bio + base fields are returned even for a
 * "cold" viewer (someone signed in but not linked to this kid) — that
 * matches the web /children/[N] rules, where the profile is public and
 * only correspondence + updates are gated.
 */

import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { morePhotosNewestFirst } from '@/lib/more-photos';
import {
  createSuccessResponse,
  withErrorHandling,
  NotFoundError,
  ValidationError,
} from '@/lib/errors';
import { requireMobileAuth } from '@/lib/auth';
import {
  findSponsorshipForEmailAndClaimedNumber,
  getViewerSponsorshipForChild,
} from '@/lib/db/queries';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { kidMessages } from '@/lib/db/schema';
import { notChristmasCard } from '@/lib/penpal-cycle';
import { getViewerEmails } from '@/lib/mobile-viewer';
import { resolveShirtNumberForClaim } from '@/lib/claim-resolve';
import { findStayForKid } from '@/lib/stay-for-kid';
import { getNumberLock } from '@/lib/number-lock';
import { sponsorGradeLabel, ageYearsFromDob } from '@/lib/mobile/format';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export interface MobileKidBio {
  fullName: string;
  ageYears: number | null;
  gradeLabel: string | null;
  /** What the kid loves — rendered as its own labeled row. */
  loves: string | null;
  family: string | null;
  homeVillage: string | null;
  /** e.g. "Ojok means 'born with God's blessing'". Story, not trivia. */
  nameMeaning: string | null;
  sponsoredSince: string | null;
}

export type MobileKidViewerRole =
  | 'monthly'
  | 'holder'
  | 'otherSponsor'
  | 'anonymous';

export interface MobileKidViewer {
  roleForKid: MobileKidViewerRole;
  canReadNotes: boolean;
  canWriteNotes: boolean;
  canReadUpdates: boolean;
  /** True when the viewer can claim this number right now — nobody
   *  (including them) holds it yet. Drives the reveal screen's
   *  "Keep #N" CTA. */
  canClaim: boolean;
  /**
   * Holder only: whether the letter that came with the shirt is
   * still unsent ('available'), already used ('spent'), or not
   * applicable (null — monthly sponsors write freely, strangers
   * don't write at all). Drives the "your included letter is ready
   * to send" moments in the client.
   */
  freeLetter: 'available' | 'spent' | null;
}

export interface MobileKidResponse {
  reserved: boolean;
  id: string;
  firstName: string;
  shirtNumber: number | null;
  photoUrl: string | null;
  photoUrls: string[];
  ageYears: number | null;
  gradeLabel: string | null;
  /** One human detail for the reveal screen, composed from the kid's
   *  "loves" field. Null when we don't have one. */
  intro: string | null;
  bio: MobileKidBio;
  /** The kid's own words — pull-quote treatment on the client. */
  childQuote: string | null;
  /** The teacher's line about this kid, with attribution. */
  teacherQuote: { text: string; name: string | null } | null;
  viewer: MobileKidViewer;
}

/** Compose the reveal screen's one-line human detail. */
function introFor(firstName: string, loves: string | null): string | null {
  const detail = loves?.trim().replace(/\.+$/, '');
  if (!detail) return null;
  return `${firstName} loves ${detail}.`;
}

async function handler(
  request: NextRequest,
  context: { params: Promise<{ shirtNumber: string }> }
): Promise<NextResponse> {
  const method = 'GET';
  const { shirtNumber: raw } = await context.params;
  const shirtNumber = parseInt(raw, 10);
  const path = `/api/mobile/v1/kids/${raw}`;
  logger.apiRequest(method, path);

  if (isNaN(shirtNumber) || shirtNumber <= 0) {
    throw new ValidationError('Invalid shirt number');
  }

  const viewer = await requireMobileAuth(request);

  // Same lock as the web kid page: a number not yet out shows no kid.
  if ((await getNumberLock(shirtNumber)).state !== 'open') {
    throw new NotFoundError('Kid not found');
  }

  const identity = await resolveShirtNumberForClaim(shirtNumber);
  if (!identity) {
    throw new NotFoundError('Kid not found');
  }
  const child = identity.canonicalRow;

  // Reserved-for-auction kids don't have a profile to surface.
  if (identity.reservedForAuction) {
    logger.apiResponse(method, path, 200);
    return createSuccessResponse({
      reserved: true,
      id: child.id,
      firstName: identity.firstName,
      shirtNumber: shirtNumber,
      photoUrl: null,
      photoUrls: [],
      ageYears: null,
      gradeLabel: null,
      intro: null,
      bio: {
        fullName: '',
        ageYears: null,
        gradeLabel: null,
        loves: null,
        family: null,
        homeVillage: null,
        nameMeaning: null,
        sponsoredSince: null,
      },
      childQuote: null,
      teacherQuote: null,
      viewer: {
        roleForKid: 'anonymous',
        canReadNotes: false,
        canWriteNotes: false,
        canReadUpdates: false,
        canClaim: false,
        freeLetter: null,
      },
    } satisfies MobileKidResponse);
  }

  // ── Viewer-role resolution ────────────────────────────────────────
  // Per-NUMBER first (claimed_shirt_number is the authoritative
  // ownership column), then child-identity fallback for pre-backfill
  // rows. Both checks run across the viewer's whole email set.
  const emails = await getViewerEmails(viewer);

  let roleForKid: MobileKidViewerRole = 'anonymous';
  let sponsoredSince: string | null = null;
  let matched = false;
  for (const email of emails) {
    const byNumber = await findSponsorshipForEmailAndClaimedNumber(
      email,
      shirtNumber
    );
    if (byNumber) {
      const amount = Number(byNumber.monthlyAmount ?? 0);
      roleForKid =
        byNumber.status === 'Active' && amount > 0 ? 'monthly' : 'holder';
      sponsoredSince = byNumber.sponsorshipStartDate ?? null;
      matched = true;
      if (roleForKid === 'monthly') break;
      // No `continue` here. A holder of the number who went monthly
      // from the kid's page pays on a second row with no number on it,
      // and the look by kid below is what finds that row. Skipping it
      // left a paying sponsor on the holder tier in the app.
    }
    const summary = await getViewerSponsorshipForChild(email, {
      id: child.id,
      childId: child.childId ?? identity.childIdLegacy,
    });
    if (summary) {
      const kind = summary.kind === 'sponsor' ? 'monthly' : 'holder';
      // Don't demote a monthly found under another email. And when
      // this email holds the number, only a monthly found by kid
      // replaces what the number's own row said: another $0 row on
      // the same kid must not change the "since" date.
      if (roleForKid !== 'monthly' && (kind === 'monthly' || !byNumber)) {
        roleForKid = kind;
        sponsoredSince = summary.sponsorshipStartDate ?? null;
      }
      matched = true;
      if (kind === 'monthly') break;
    }
  }

  // A Stay bought with the shirt that was never tied to the number
  // (src/lib/stay-for-number.ts). The viewer holds one of this kid's
  // numbers on a $0 row and pays monthly on a row with no kid on it.
  // The app decides the write button and the "$25 a month" card from
  // this role, so without the look a paying sponsor is locked out and
  // asked to pay again. Same rule as the web kid page.
  if (matched && roleForKid === 'holder') {
    try {
      const found = await findStayForKid(emails, { recordId: child.id, shirtNumber });
      if (found) {
        roleForKid = 'monthly';
        sponsoredSince = found.stay.sponsorshipStartDate ?? sponsoredSince;
      }
    } catch {
      // The look is optional. A failure leaves the holder tier.
    }
  }

  // Claimability — only meaningful for viewers with no relationship
  // to this number. The claim endpoint re-checks authoritatively; this
  // flag just decides whether the reveal screen offers the CTA.
  let canClaim = false;
  if (!matched) {
    try {
      const { isNumberClaimedOutsideEmails } = await import(
        '@/lib/db/queries'
      );
      const takenByOther = await isNumberClaimedOutsideEmails(
        shirtNumber,
        identity.childUuid ? null : identity.childIdLegacy,
        emails
      );
      canClaim = !takenByOther;
    } catch {
      canClaim = false;
    }
  }

  // Holder free letter — the printed shirt insert promises "a letter
  // to them, and a letter back." A holder who claimed this number gets
  // exactly one letter; spent-ness reads kid_messages directly (any
  // non-declined sponsor_to_kid row from any of the viewer's emails),
  // same source of truth as the thread route and the web notes gate.
  let freeLetter: 'available' | 'spent' | null = null;
  if (roleForKid === 'holder') {
    try {
      const prior = await db
        .select({ id: kidMessages.id })
        .from(kidMessages)
        .where(
          and(
            inArray(sql`lower(${kidMessages.sponsorEmail})`, emails),
            eq(kidMessages.childId, child.id),
            eq(kidMessages.direction, 'sponsor_to_kid'),
            ne(kidMessages.status, 'declined'),
            notChristmasCard
          )
        )
        .limit(1);
      freeLetter = prior.length === 0 ? 'available' : 'spent';
    } catch {
      // Fail closed on the WRITE right (no accidental extra letters),
      // open on the read.
      freeLetter = 'spent';
    }
  }

  const canReadNotes = roleForKid === 'monthly' || roleForKid === 'holder';
  const canWriteNotes =
    roleForKid === 'monthly' || freeLetter === 'available';
  const canReadUpdates = roleForKid === 'monthly' || roleForKid === 'holder';

  const ageYears = ageYearsFromDob(child.dateOfBirth);
  const gradeLabel = sponsorGradeLabel(child.gradeClass);

  const bio: MobileKidBio = {
    fullName:
      child.displayName ||
      `${child.firstName ?? 'Child'} ${child.lastInitial ?? ''}`.trim(),
    ageYears,
    gradeLabel,
    loves: child.loves ?? null,
    family: child.familyContext ?? null,
    homeVillage: child.homeVillage ?? null,
    nameMeaning: child.nameMeaning ?? null,
    sponsoredSince: sponsoredSince
      ? new Date(sponsoredSince).toISOString()
      : null,
  };

  const responseBody: MobileKidResponse = {
    reserved: false,
    id: child.id,
    firstName: identity.firstName,
    // Always the number the viewer asked about — for cycle numbers the
    // canonical row's own number is a different shirt entirely.
    shirtNumber,
    photoUrl: child.profilePhotoUrl ?? null,
    // The kid's extra photos are for the sponsor and the number
    // holder only, the same rule as the kid's page.
    photoUrls:
      roleForKid === 'monthly' || roleForKid === 'holder'
        ? morePhotosNewestFirst(child.photoUrls, child.profilePhotoUrl)
        : [],
    ageYears,
    gradeLabel,
    intro: introFor(identity.firstName, child.loves ?? null),
    bio,
    // The kid's own words + the teacher's — the strongest narrative
    // assets in the database, previously mislabeled into bio rows
    // ("Wants to be: <a quote>"). Now first-class so the client can
    // give them pull-quote treatment. Null-safe: most kids don't have
    // them yet, and empty is correct, not broken.
    childQuote: child.childQuote?.trim() || null,
    teacherQuote: child.teacherQuote?.trim()
      ? {
          text: child.teacherQuote.trim(),
          name: child.teacherName?.trim() || null,
        }
      : null,
    viewer: {
      roleForKid,
      canReadNotes,
      canWriteNotes,
      canReadUpdates,
      canClaim,
      freeLetter,
    },
  };

  logger.apiResponse(method, path, 200);
  return createSuccessResponse(responseBody);
}

export const GET = withErrorHandling(
  handler,
  'GET',
  '/api/mobile/v1/kids/[shirtNumber]'
);
