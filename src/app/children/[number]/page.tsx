import { cache } from 'react';
import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import Link from 'next/link';
import Image from 'next/image';
import { BANNavigation } from '@/components/BANNavigation';
import { BANFooter } from '@/components/BANFooter';
import { getNumberLock } from '@/lib/number-lock';
import { LockedNumber } from './LockedNumber';
import { RevealBeacon } from './RevealBeacon';
import { MobileAppBanner } from './MobileAppBanner';
import { detectPlatform } from '@/lib/deferred-link';
import { headers } from 'next/headers';
import { RevealOverlay } from './RevealOverlay';
import { ReassignReveal } from './ReassignReveal';
// SponsorButton import removed 2026-07-08 — the only remaining
// render path (the cold-visitor "Want {firstName} to be yours?" box
// above) was folded into PenpalBox's anon variant, so the button
// component isn't needed on the page. File itself stays in the tree
// (unchanged) for future reuse.
import { ClaimMatchCard } from './ClaimMatchCard';
import { SponsorPortalSections } from './SponsorPortalSections';
import { ChildDocuments } from './ChildDocuments';
import { morePhotosNewestFirst } from '@/lib/more-photos';
import { CampusNewsfeed } from './CampusNewsfeed';
import {
  getRecentCampusNewsletters,
  type CampusNewsletterEntry,
} from '@/lib/newsletter-feed';
// SponsorRecoveryForm was retired 2026-07-16 (sign-in moved to
// /signin) and deleted 2026-10-28; git history has it.
import { OtherKidsAtCampus } from './OtherKidsAtCampus';
import { ClaimThisNumberCard } from './ClaimThisNumberCard';
import { ChristmasGiftCard, type ChristmasCardState } from './ChristmasGiftCard';
import { CHRISTMAS, christmasClosesLabel, christmasIsOpen } from '@/lib/christmas';
// RelationshipCard reinstated 2026-08-02 — the component was authored
// as "the only ask the page makes" but fell out of the render tree in
// the 2026-07-08 restructure, leaving signed-in holders with NO
// sponsorship option anywhere on the page (Kevin's audit). It renders
// above the campus newsfeed: $25/mo ask for signed-in non-sponsors,
// quiet "you're already in this" acknowledgment for sponsors.
import { RelationshipCard } from './RelationshipCard';
import { SponsorIntentRunner } from './SponsorIntentRunner';
import { ClaimGate } from './ClaimGate';
import { LocationBlock } from './LocationBlock';
import { kidPresenceLine } from '@/lib/campus-time';
import { YourKidsStrip } from '@/components/YourKidsStrip';
// AlreadySponsoringBanner was folded into the viewer-state strip
// 2026-07-08 and deleted 2026-10-28; git history has it.
import { AnonStripShimmer } from './AnonStripShimmer';
import { NumberDedicationCard } from './NumberDedicationCard';
import { dedicationForNumber } from '@/lib/number-dedications';
import { RecentKidsTracker } from '@/components/RecentKidsTracker';
import { MarkKidUpdatesSeen } from '@/components/MarkKidUpdatesSeen';
import {
  gradeLabelForSponsor,
  isGradeCode,
  type GradeCode,
} from '@/lib/grades';
import { RecentKidsStrip } from '@/components/RecentKidsStrip';
import {
  getViewerEmail as getViewerEmailFromSession,
  getViewerSponsorCode as getViewerSponsorCodeFromSession,
} from '@/lib/sponsor-session';
import {
  getChildByShirtNumber as getChildByShirtNumberFromDb,
  getChildByChildId,
  getDonorByStripeCustomerId,
  getSotmHistoryForChild,
  getNoteThreadForSponsorAndChild,
  numberHolding,
  type SotmHistoryEntry,
  type NoteThreadEntry,
} from '@/lib/db/queries';
import { AwardsTimeline } from './AwardsTimeline';
import { SendNoteComposer } from './SendNoteComposer';
import { NotesThread } from './NotesThread';
import { PenpalBox } from './PenpalBox';
import { PenpalBoxSponsorCta } from './PenpalBoxSponsorCta';
import { ReorderShirtCard } from './ReorderShirtCard';
import { canReorderNumber } from '@/lib/reorder-number';
import {
  getViewerWriteStatus,
  hasSentChristmasCard,
  type ViewerWriteStatus,
} from '@/lib/penpal-cycle';
// ShareKidCard (the "Take {firstName} with you" block) was hidden
// 2026-07-08 per Kevin ("hide this part for now... i dont love it")
// and deleted 2026-10-28; git history has it if it comes back.
import { resolveShirtToKid } from '@/lib/cycle';
import { canonicalShirtNumber } from '@/lib/mobile/shirt-cycle';
import { findStayForKid } from '@/lib/stay-for-kid';
import { CANONICAL_ROSTER_MAX } from '@/lib/roster-config';
import { db } from '@/lib/db/client';
import {
  children as childrenTable,
  sponsorships as sponsorshipsTable,
  donations as donationsTable,
  childUpdates as childUpdatesTable,
  type Child,
  type Sponsorship,
} from '@/lib/db/schema';
import { and, desc, eq, isNotNull, or, sql as drizzleSql } from 'drizzle-orm';

// Never statically optimize or cache this page. Sponsorship status and child
// data changes over time, and a stale empty cache entry would manifest as a
// false 404 on active numbers.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

// ─── Postgres → Airtable-shape adapters ────────────────────────────
//
// The page's render code was written for Airtable's PascalCase field
// shape (`f.ChildID`, `f.ProfilePhoto[0].url`, etc.). Rather than
// rewriting hundreds of lines of JSX, we project Postgres rows into
// the same shape and hand the existing code untouched objects.

type StoredAttachment = {
  url: string;
  filename: string;
  size?: number;
  type?: string;
};

/**
 * Project the jsonb attachment arrays on `children` into the
 * Airtable attachment shape the render code expects. Defensive about
 * the column shape: rows written before the meta object existed can
 * be bare URL strings, and a hand-edited row can be null.
 */
function attachmentsToAirtable(
  raw: unknown,
  prefix: string
): NonNullable<AirtableChildRecord['fields']['ReportCards']> {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry, idx) => {
      if (typeof entry === 'string') {
        return {
          id: `${prefix}-${idx}`,
          url: entry,
          filename: entry.split('/').pop() || `${prefix}-${idx + 1}`,
        };
      }
      const a = entry as Partial<StoredAttachment> | null;
      if (!a || typeof a.url !== 'string' || !a.url) return null;
      return {
        id: `${prefix}-${idx}`,
        url: a.url,
        filename: a.filename || a.url.split('/').pop() || `${prefix}-${idx + 1}`,
        size: typeof a.size === 'number' ? a.size : undefined,
        type: typeof a.type === 'string' ? a.type : undefined,
      };
    })
    .filter((a): a is NonNullable<typeof a> => a !== null);
}

function childToAirtableFields(c: Child): AirtableChildRecord['fields'] {
  return {
    ChildID: c.childId ?? undefined,
    DisplayName: c.displayName ?? undefined,
    FirstName: c.firstName ?? undefined,
    LastInitial: c.lastInitial ?? undefined,
    ShirtNumber: c.shirtNumber ?? undefined,
    GradeClass: c.gradeClass ?? undefined,
    ProfilePhoto: c.profilePhotoUrl
      ? [{ url: c.profilePhotoUrl, filename: '' }]
      : undefined,
    Notes: c.notes ?? undefined,
    Status: c.status ?? undefined,
    DateOfBirth: c.dateOfBirth ?? undefined,
    ReservedForAuction: c.reservedForAuction ?? undefined,
    ShirtAssignedAt: c.shirtAssignedAt
      ? new Date(c.shirtAssignedAt).toISOString()
      : undefined,
    HomeVillage: c.homeVillage ?? undefined,
    FamilyContext: c.familyContext ?? undefined,
    Loves: c.loves ?? undefined,
    ChildQuote: c.childQuote ?? undefined,
    TeacherName: c.teacherName ?? undefined,
    TeacherQuote: c.teacherQuote ?? undefined,
    NameMeaning: c.nameMeaning ?? undefined,
    // SOTM display uses the MONTH text ("July 2026"), not the boolean.
    // The boolean is legacy schema — the SOTM approve endpoint writes
    // both, but only studentOfMonthMonth carries the label we render
    // in the badge ("Student of the Month · July 2026"). Reading the
    // boolean here rendered "Student of the Month · true" for weeks.
    // Falls through to undefined when there's no active award.
    StudentOfMonth: c.studentOfMonthMonth || undefined,
    StudentOfMonthReason: c.studentOfMonthReason ?? undefined,
    DepartedAt: c.departedAt ? new Date(c.departedAt).toISOString() : undefined,
    DepartureNote: c.departureNote ?? undefined,
    // Report cards + letters uploaded through /admin/roster/[number]
    // land in children.report_card_urls / children.letter_urls as
    // [{url, filename, size, type}]. They were stubbed to [] during
    // the June 2026 Postgres migration and stayed empty for two
    // months while the upload endpoint kept emailing sponsors
    // "<kid>'s report card is up" — the file was on disk and nothing
    // on the page ever read it. Synthesize an id per attachment so
    // the render code has a stable React key.
    ReportCards: attachmentsToAirtable(c.reportCardUrls, 'report-card'),
    Letters: attachmentsToAirtable(c.letterUrls, 'letter'),
    // The kid's extra photos from the campus, newest first. Same
    // sponsor/holder-only rule as the two lists above.
    MorePhotos: morePhotosNewestFirst(c.photoUrls, c.profilePhotoUrl),
  };
}

function sponsorshipToAirtableFields(
  s: Sponsorship,
  child?: Child | null
): AirtableSponsorshipRecord['fields'] {
  return {
    ChildID: s.childIdLegacy ?? child?.childId ?? undefined,
    ChildDisplayName: s.childDisplayName ?? child?.displayName ?? undefined,
    ChildAge: s.childAge ?? undefined,
    ChildLocation: s.childLocation ?? undefined,
    ChildPhoto: child?.profilePhotoUrl
      ? [{ url: child.profilePhotoUrl, filename: '' }]
      : undefined,
    Status: s.status ?? undefined,
    SponsorCode: s.sponsorCode ?? undefined,
    SponsorshipStartDate: s.sponsorshipStartDate ?? undefined,
    MonthlyAmount: s.monthlyAmount ? Number(s.monthlyAmount) : undefined,
    ChildRevealedAt: s.childRevealedAt
      ? new Date(s.childRevealedAt).toISOString()
      : undefined,
    LastReassignedAt: s.lastReassignedAt
      ? new Date(s.lastReassignedAt).toISOString()
      : undefined,
    PreviousChildIDs: s.previousChildIds ?? undefined,
  };
}

interface ChildPageProps {
  params: Promise<{ number: string }>;
  searchParams?: Promise<{
    gift?: string;
    from?: string;
    just_signed_in?: string;
    /**
     * '1' on a link from one of our emails that already named the kid
     * (the Christmas 2026 email: "Christmas for Rose (#41)"). The
     * reader has met them, so the page skips Hold to Meet. Only the
     * animation is skipped: the page shows a cold visitor the same
     * things it always does.
     */
    met?: string;
    /** '1' on the way back from a paid reorder checkout: the reorder card says the order is in. */
    repeat_order?: string;
    /**
     * When set to 'me', the visitor arrived from /me and the "Back
     * to home" link on the not-found + main pages swaps to "Back to
     * My campus" pointing at /me. Any other value falls through to
     * the default. Set by the KidCard href in /me/page.tsx.
     */
    back?: string;
  }>;
}

interface AirtableChildRecord {
  id: string;
  fields: {
    ChildID?: string;
    DisplayName?: string;
    FirstName?: string;
    LastInitial?: string;
    ShirtNumber?: number;
    GradeClass?: string;
    ProfilePhoto?: Array<{ url: string; filename: string }>;
    Notes?: string;
    Status?: string;
    DateOfBirth?: string;
    ReservedForAuction?: boolean;
    ShirtAssignedAt?: string;
    // ── Structured profile fields populated via the YDO intake form.
    // Rendered conditionally on the profile page — empty = hidden block.
    HomeVillage?: string;
    FamilyContext?: string;
    Loves?: string;
    ChildQuote?: string;
    TeacherName?: string;
    TeacherQuote?: string;
    NameMeaning?: string;
    StudentOfMonth?: string;
    StudentOfMonthReason?: string;
    DepartedAt?: string;
    DepartureNote?: string;
    // ── Sponsor-only attachments uploaded via /admin/roster/[number].
    ReportCards?: Array<{ id: string; url: string; filename: string; size?: number; type?: string; thumbnails?: { large?: { url: string }; small?: { url: string } } }>;
    Letters?: Array<{ id: string; url: string; filename: string; size?: number; type?: string; thumbnails?: { large?: { url: string }; small?: { url: string } } }>;
    MorePhotos?: string[];
  };
}

interface AirtableSponsorshipRecord {
  id: string;
  fields: {
    ChildID?: string;
    ChildDisplayName?: string;
    ChildAge?: string;
    ChildLocation?: string;
    ChildPhoto?: Array<{ url: string; filename: string }>;
    Status?: string;
    SponsorCode?: string;
    SponsorshipStartDate?: string;
    MonthlyAmount?: number;
    ChildRevealedAt?: string;
    LastReassignedAt?: string;
    PreviousChildIDs?: string;
    PendingCandidateChildIDs?: string;
  };
}

/** The verified sponsorCode from the signed sponsor_session cookie. */
const getViewerSponsorCode = cache(getViewerSponsorCodeFromSession);

/**
 * Read the sponsor_session cookie and return the signed-in email.
 * This is the multi-kid identity primitive: one email may own many
 * Sponsorships across many kids. Pages should check identity via
 * email + "Sponsorship for this specific child exists?" rather than
 * via the cookie's single sponsorCode (which is single-kid-bound).
 */
// Wrapped in React cache() so multiple call sites in the same
// server render (the sponsorship-resolution helper's Promise.all
// AND the notes-thread fetch) dedupe to one cookie read instead of
// two. Cache is per-request in Next.js server components.
const getViewerEmail = cache(getViewerEmailFromSession);

/**
 * Multi-kid sponsor recognition. Given a signed-in email and a
 * child's Airtable record ID, return the matching Sponsorship if
 * the email owns this kid (any Active or Holder relationship). Used
 * to flip the kid page into sponsor view for someone whose cookie
 * doesn't carry the sponsorCode of THIS specific kid (e.g., they
 * signed in via a different kid's magic link, or they have multiple
 * Sponsorships).
 */
async function findSponsorshipByEmailForChild(
  email: string,
  childId: string,
  opts?: {
    /** The page's shirt number — rows that CLAIMED this number match
     *  regardless of how their child link is keyed. */
    shirtNumber?: number;
    /** Canonical kid behind a cycle page. Only consulted when the
     *  viewer OWNS this number (claimed_shirt_number match exists) —
     *  a #70 owner who converted to monthly gets their canonical-
     *  linked Active row recognized on /70, without leaking the
     *  canonical kid's OTHER sponsors onto every cycle shirt. */
    canonicalUuid?: string | null;
    canonicalLegacyId?: string | null;
  }
): Promise<AirtableSponsorshipRecord['fields'] | null> {
  if (!email || !childId) return null;
  try {
    // Find the child row (UUID + legacy ChildID) so we can dual-match.
    const child = await getChildByChildId(childId);
    const childUuid = child?.id;

    const n = opts?.shirtNumber;
    // "This email owns this number" — the gate for canonical-row
    // recognition on cycle pages.
    const ownsNumberExists =
      typeof n === 'number'
        ? drizzleSql`exists (
            select 1 from sponsorships s2
            where lower(s2.sponsor_email) = lower(${email})
              and s2.claimed_shirt_number = ${n}
              and s2.status in ('Active', 'Holder')
          )`
        : drizzleSql`false`;

    const rows = await db
      .select()
      .from(sponsorshipsTable)
      .where(
        and(
          // Exact, case-folded match. ILIKE is a pattern match: an
          // underscore in an address matches any character, and it
          // skips the lower(sponsor_email) index on the hottest page.
          drizzleSql`lower(${sponsorshipsTable.sponsorEmail}) = ${email.toLowerCase()}`,
          or(
            eq(sponsorshipsTable.status, 'Active'),
            eq(sponsorshipsTable.status, 'Holder')
          ),
          or(
            childUuid ? eq(sponsorshipsTable.childId, childUuid) : drizzleSql`false`,
            eq(sponsorshipsTable.childIdLegacy, childId),
            typeof n === 'number'
              ? eq(sponsorshipsTable.claimedShirtNumber, n)
              : drizzleSql`false`,
            opts?.canonicalUuid
              ? and(
                  ownsNumberExists,
                  eq(sponsorshipsTable.childId, opts.canonicalUuid)
                )
              : drizzleSql`false`,
            opts?.canonicalLegacyId
              ? and(
                  ownsNumberExists,
                  eq(sponsorshipsTable.childIdLegacy, opts.canonicalLegacyId)
                )
              : drizzleSql`false`
          )
        )
      )
      // Active-with-monthly first: when the viewer has both a $0
      // Holder row (the claim) and an Active monthly row (the
      // conversion), the monthly row decides their view.
      .orderBy(
        drizzleSql`case when ${sponsorshipsTable.status} = 'Active' then 0 else 1 end`,
        drizzleSql`${sponsorshipsTable.monthlyAmount} desc nulls last`
      )
      .limit(1);
    if (!rows[0]) return null;
    return sponsorshipToAirtableFields(rows[0], child ?? null);
  } catch {
    return null;
  }
}

/** Read the ban_buyer_session cookie set on /shirts/success. Returns the
 *  Stripe Checkout Session ID (cs_...) if present and well-formed,
 *  otherwise null. Memo §2 one-tap prerequisite. */
async function getBuyerSessionId(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get('ban_buyer_session');
    if (!raw) return null;
    const v = raw.value.trim();
    if (!v.startsWith('cs_')) return null;
    return v;
  } catch {
    return null;
  }
}

/**
 * Resolve the visitor's buyer context from their `ban_buyer_session`
 * cookie. Under the May 2026 stockpile model, buyer-side Donations no
 * longer carry a Child link (the match isn't known at checkout), so
 * we identify the buyer purely by their Stripe Checkout Session ID
 * and pass that identity through to two downstream consumers:
 *
 *   1. The SponsorButton, which prefills checkout with the buyer's
 *      saved payment method when they tap "sponsor this kid."
 *   2. The ClaimMatchCard, which only renders for Shirt + Stay buyers
 *      who haven't yet claimed any child — turning their first
 *      /[number] visit into the match event.
 *
 * Returns null only when the cookie's Donation can't be resolved at
 * all (most likely a forged or expired cookie). A real buyer with
 * any donation source resolves successfully.
 */
async function resolveBuyerContext(
  sessionId: string
): Promise<{
  customerId: string | null;
  email: string | null;
  donorRecordId: string | null;
  isShirtMonthly: boolean;
} | null> {
  if (!sessionId.startsWith('cs_')) return null;
  try {
    const rows = await db
      .select()
      .from(donationsTable)
      .where(eq(donationsTable.stripeCheckoutSessionId, sessionId))
      .limit(1);
    if (!rows[0]) return null;
    const donation = rows[0];
    const source = donation.donationSource || '';
    const isRecurring = Boolean(donation.recurringDonation);
    return {
      customerId: donation.stripeCustomerId,
      email: donation.donorEmailAtDonation,
      // The render code only checks truthiness of donorRecordId. We pass
      // the Postgres donor UUID; downstream code uses it to look up
      // "donor already has an active sponsorship?" via the same id.
      donorRecordId: donation.donorId,
      isShirtMonthly: source === 'Shirt + Monthly' && isRecurring,
    };
  } catch (err) {
    console.warn('[children/page] Buyer context lookup failed', err);
    return null;
  }
}

/**
 * Pull the most recent visible Child Update for a specific child. The
 * sponsor view surfaces this above the merch grid as "the latest from
 * {firstName}" — photos and short updates the YDO team batches each
 * term. Drafts and rejected records stay hidden via VisibleToSponsor.
 */
async function getLatestChildUpdate(
  child: { id: string; childId: string }
): Promise<{
  title: string;
  content: string;
  photos: Array<{ url: string; filename?: string }>;
  updateDate?: string;
} | null> {
  if (!child.id && !child.childId) return null;
  try {
    // Dual-match on UUID + legacy ChildID so cycle records (which
    // carry legacy ChildID HSP/BAN-NNN but no canonical UUID) still
    // surface their canonical kid&rsquo;s updates. Order by publishedAt
    // (actual publish event) not updateDate (editorial date) — two
    // updates from the same field day can publish out of order, and
    // the published date is what sponsors see.
    const rows = await db
      .select({
        title: childUpdatesTable.title,
        content: childUpdatesTable.content,
        photoUrls: childUpdatesTable.photoUrls,
        publishedAt: childUpdatesTable.publishedAt,
        updateDate: childUpdatesTable.updateDate,
      })
      .from(childUpdatesTable)
      .where(
        and(
          eq(childUpdatesTable.visibleToSponsor, true),
          isNotNull(childUpdatesTable.publishedAt),
          or(
            child.id ? eq(childUpdatesTable.childId, child.id) : drizzleSql`false`,
            eq(childUpdatesTable.childIdLegacy, child.childId)
          )
        )
      )
      .orderBy(desc(childUpdatesTable.publishedAt))
      .limit(1);
    const r = rows[0];
    if (!r) return null;
    const photos = (r.photoUrls as string[] | null) ?? [];
    return {
      title: r.title || '',
      content: r.content || '',
      photos: photos.map(url => ({ url })),
      updateDate: r.updateDate ?? undefined,
    };
  } catch (err) {
    console.warn('[children/page] Child Update fetch failed', err);
    return null;
  }
}

/**
 * Compute retention-friendly impact stats from the sponsorship start
 * date. These are honest descriptions of what the campus has been
 * doing while the sponsor has been on board — not 1:1 financial
 * earmarking (see funding_model.md).
 */
// computeSponsorStats was removed 2026-07-10 alongside the stats
// strip in SponsorPortalSections. Sponsor days / meals / school-days /
// total $ are no longer surfaced anywhere in the app; keeping the
// pure-computation helper around was dead weight.

/**
 * Returns true when this donor already has an Active Sponsorship in
 * Airtable. We use this to suppress the ClaimMatchCard for buyers
 * who've already claimed (or were manually sponsored by Kevin) — the
 * card should only fire on the first /[number] visit by a brand-new
 * Shirt + Stay buyer. Multi-child sponsorship is still supported via
 * the normal sponsor button.
 */
/**
 * The Postgres sponsorships table doesn&rsquo;t carry a direct donor FK
 * (we kept the Airtable era&rsquo;s denormalized model: each sponsorship
 * stores the SPONSOR EMAIL, and donors are joined by email). To
 * answer &ldquo;does this donor have any active sponsorship?&rdquo; we look up
 * the donor&rsquo;s email by id, then search sponsorships by that email.
 *
 * `donorRecordId` here is the Postgres donors.id UUID (passed
 * through from resolveBuyerContext).
 */
/**
 * The Postgres sponsorships table doesn&rsquo;t carry a direct donor FK
 * (we kept the Airtable era&rsquo;s denormalized model: each sponsorship
 * stores the SPONSOR EMAIL, and donors are joined by email). To
 * answer &ldquo;does this donor have any active sponsorship?&rdquo; we look up
 * the donor&rsquo;s email by id, then search sponsorships by that email.
 *
 * `donorRecordId` here is the Postgres donors.id UUID, passed through
 * from resolveBuyerContext.
 */
async function donorHasActiveSponsorship(donorRecordId: string): Promise<boolean> {
  if (!donorRecordId) return false;
  try {
    const donor = await db.execute(
      drizzleSql`select email from donors where id = ${donorRecordId} limit 1`
    );
    const donorRows = (donor as unknown as { rows?: Array<{ email: string }> }).rows
      ?? (donor as unknown as Array<{ email: string }>);
    const email = donorRows?.[0]?.email;
    if (!email) return false;

    const rows = await db
      .select({ id: sponsorshipsTable.id })
      .from(sponsorshipsTable)
      .where(
        and(
          drizzleSql`lower(${sponsorshipsTable.sponsorEmail}) = ${email.toLowerCase()}`,
          eq(sponsorshipsTable.status, 'Active')
        )
      )
      .limit(1);
    return rows.length > 0;
  } catch (err) {
    console.warn('[children/page] Donor sponsorship check failed', err);
    // Fail OPEN: when we can&rsquo;t check, show the claim card. A
    // doubled CTA is recoverable; silently hiding the conversion
    // ritual for new shirt+monthly buyers is not. The original
    // &ldquo;fail closed&rdquo; pattern hid the card on any transient DB
    // hiccup, which broke conversion under any latency spike. The
    // claim API itself is idempotent on the back end, so a
    // double-tap can&rsquo;t cause a double-claim race.
    return false;
  }
}

/**
 * Bundler around the buyer-context chain so the page-level Promise.all
 * can treat it as one promise. Returns null/false on the cheap path
 * (viewer is already the sponsor) so the chain short-circuits before
 * the cookie + DB lookups fire.
 */
async function resolveBuyerBundle(
  viewerIsSponsor: boolean | undefined,
  recordId: string | undefined
): Promise<{
  buyerContext: Awaited<ReturnType<typeof resolveBuyerContext>> | null;
  showClaimCard: boolean;
}> {
  if (viewerIsSponsor || !recordId) {
    return { buyerContext: null, showClaimCard: false };
  }
  const buyerSessionId = await getBuyerSessionId();
  if (!buyerSessionId) return { buyerContext: null, showClaimCard: false };
  const buyerContext = await resolveBuyerContext(buyerSessionId);
  let showClaimCard = false;
  if (
    buyerContext?.isShirtMonthly &&
    buyerContext.donorRecordId &&
    !(await donorHasActiveSponsorship(buyerContext.donorRecordId))
  ) {
    showClaimCard = true;
  }
  return { buyerContext, showClaimCard };
}

/**
 * Bundler around the sponsor portal fetch. Returns null for non-
 * sponsors so the Promise.all short-circuits without hitting the
 * child-updates query. Stats are pure computation; latestChildUpdate
 * is the one actual DB call here.
 */
async function resolvePortalData(child: {
  viewer_is_sponsor?: boolean;
  record_id?: string;
  child_id?: string;
}): Promise<{
  latestChildUpdate: Awaited<ReturnType<typeof getLatestChildUpdate>>;
} | null> {
  if (!child.viewer_is_sponsor || (!child.record_id && !child.child_id)) {
    return null;
  }
  const latestChildUpdate = await getLatestChildUpdate({
    id: child.record_id ?? '',
    childId: child.child_id ?? '',
  });
  return { latestChildUpdate };
}

// Cycle-number to canonical-kid safety net. The Batches table is the
// source of truth (resolveShirtToKid); this hardcoded era formula only
// runs when a number has no batch, and it refuses anything past #300.
// One copy for the whole app: src/lib/mobile/shirt-cycle.ts, tested in
// tests/cycle.test.ts against the Batches math for every number 54..300.
//
// Roster gap note: #47 has no real child enrolled. Its children row is
// a full copy of Asenath (#3) so /47 renders like /3.

// Canonical roster max — see @/lib/roster-config. Anything past this
// is a cycle number that MUST resolve to a canonical kid via the
// Batches table, not via a direct row lookup.
// (CANONICAL_ROSTER_MAX imported at the top of the file.)

// React cache() deduplicates calls within a single server request.
// Both generateMetadata() and the page component call this function,
// so without cache() the page would hit Postgres twice per kid render.
const getChildByShirtNumber = cache(async function getChildByShirtNumber(shirtNumber: number) {
  try {
    // For shirt numbers PAST the canonical roster (i.e. Batch 2, 3,
    // 4+ cycle numbers), always resolve via the Batches table first.
    // Direct row lookup for these numbers would risk reading a stale
    // duplicate that no update flow writes to. Numbers 1..53 use the
    // direct-row lookup as before — that's the canonical row itself.
    let childRow =
      shirtNumber <= CANONICAL_ROSTER_MAX
        ? await getChildByShirtNumberFromDb(shirtNumber)
        : null;

    // Track whether the row came from real DB data or was synthesized
    // via cycle math. Sponsorships are keyed to specific Children
    // rows; a synthesized row has no real id and must NOT be
    // UUID-matched against existing sponsorships (that would leak
    // the canonical kid's sponsor onto every cycle shirt).
    let isSynthesizedCycleRow = false;

    // The canonical children row behind a synthesized cycle row.
    // RECOGNITION stays per-number (the synthesized identity above),
    // but CORRESPONDENCE — notes, the one-letter cycle, personal
    // updates, awards — flows to the real kid. The letter template we
    // ship in every bag promises "sign in with your email → upload
    // the photo," and every shirt going out today carries a cycle
    // number, so the composer has to work here. kid_messages rows are
    // scoped by (sponsor email, child) so two holders of different
    // numbers mapping to the same kid keep separate threads.
    let cycleCanonicalRow: Awaited<ReturnType<typeof getChildByChildId>> | null =
      null;

    // Cycle-math fallback: if no Children row carries this shirt
    // number, resolve via the Batches table&rsquo;s locked roster
    // snapshot (cycle.ts). The Batches model is the source of
    // truth for shirt N → kid mapping per core_model.md §2; new
    // batches Kevin opens past #150 will Just Work because the
    // resolver reads from DB, not a hardcoded formula. If Batches
    // returns nothing (e.g., shirt sold under a batch we haven&rsquo;t
    // opened yet), we fall back to the hardcoded canonical formula
    // as a safety net — that path will retire once every shirt has
    // a Batches row covering it.
    if (!childRow) {
      let canonicalChildId: string | null = null;
      try {
        const resolved = await resolveShirtToKid(shirtNumber);
        if (resolved?.childRecordId) {
          canonicalChildId = resolved.childRecordId;
        }
      } catch (e) {
        console.warn('[children/page] Batches resolver failed', e);
      }

      let canonical = canonicalChildId
        ? await getChildByChildId(canonicalChildId)
        : null;

      // Hardcoded-formula fallback for any shirt that doesn&rsquo;t
      // resolve via Batches. Keep until every batch is in the DB.
      if (!canonical) {
        const canonicalNum = canonicalShirtNumber(shirtNumber);
        if (canonicalNum) {
          canonical = await getChildByShirtNumberFromDb(canonicalNum);
        }
      }

      if (canonical) {
        // Synthesize a cycle-record: canonical kid's data, but
        // identity (shirt_number, child_id) stays bound to the
        // requested cycle shirt number. The synthesized row has
        // id='' so downstream sponsorship lookups do NOT match
        // the canonical kid's UUID — only legacy ChildID matches
        // count for cycle records. This is the privacy boundary:
        // a sponsor of Isaiah (#15) must not be recognized on
        // every cycle shirt that maps to #15 (#67, #119, …).
        childRow = {
          ...canonical,
          id: '',
          shirtNumber: shirtNumber,
          childId: `HSP/BAN-${String(shirtNumber).padStart(3, '0')}`,
        };
        isSynthesizedCycleRow = true;
        cycleCanonicalRow = canonical;
      }
    }

    if (!childRow) {
      console.warn('[children/page] No child record found for shirt number', {
        shirtNumber,
      });
      return null;
    }

    const recordId = childRow.id;
    const baseChild = childToAirtableFields(childRow);

    // Cycle-record fallback: if this is a cycle number and the
    // current record lacks photo + structured fields, fetch the
    // canonical kid's record and merge their profile fields onto
    // ours. Identity fields (ShirtNumber, ChildID, DisplayName) stay
    // with the cycle record; presentation fields (ProfilePhoto,
    // HomeVillage, FamilyContext, ChildQuote, etc.) come from the
    // canonical kid. Almost always a no-op in the Postgres world
    // because every children row carries its own data.
    const canonicalNum = canonicalShirtNumber(shirtNumber);
    const isSparse = !(baseChild.ProfilePhoto?.length) &&
      !baseChild.HomeVillage &&
      !baseChild.FamilyContext &&
      !baseChild.Loves &&
      !baseChild.ChildQuote &&
      !baseChild.TeacherQuote &&
      !baseChild.NameMeaning &&
      !baseChild.Notes;
    let canonicalChildFields: AirtableChildRecord['fields'] | null = null;
    if (canonicalNum && isSparse) {
      try {
        const canonRow = await getChildByShirtNumberFromDb(canonicalNum);
        if (canonRow) canonicalChildFields = childToAirtableFields(canonRow);
      } catch {
        // Best effort — fall through to whatever the cycle record has.
      }
    }

    // Build the effective child fields: cycle-record identity overrides,
    // canonical kid's presentation fields fill in the gaps.
    const child: AirtableChildRecord['fields'] = canonicalChildFields
      ? {
          ...canonicalChildFields,
          // Identity stays with this number's record:
          ChildID: baseChild.ChildID || canonicalChildFields.ChildID,
          ShirtNumber: baseChild.ShirtNumber,
          DisplayName: baseChild.DisplayName || canonicalChildFields.DisplayName,
          FirstName: baseChild.FirstName || canonicalChildFields.FirstName,
          LastInitial: baseChild.LastInitial || canonicalChildFields.LastInitial,
          Status: baseChild.Status || canonicalChildFields.Status,
          ReservedForAuction: baseChild.ReservedForAuction,
          ShirtAssignedAt: baseChild.ShirtAssignedAt,
        }
      : baseChild;
    const childId = child.ChildID;

    // Reserved-for-auction numbers short-circuit here. The Child record exists
    // to hold the number, but we don't want to expose placeholder details
    // publicly. Caller will render a dedicated "reserved" view instead.
    if (child.ReservedForAuction) {
      return {
        reserved: true as const,
        child_id: childId || `RESERVED-${shirtNumber}`,
        correspondence_record_id: '',
        correspondence_child_id: '',
        display_name: '',
        first_name: undefined,
        age: undefined,
        grade_class: undefined,
        fun_fact: undefined,
        photo_url: undefined,
        location: 'Gulu, Northern Uganda',
        sponsorship_status: undefined,
      };
    }

    // Fire the sponsorship lookup and cookie read in parallel.
    // The sponsorship call depends on childId but NOT on the cookie,
    // and the cookie read is pure I/O — no reason to serialize them.
    //
    // Synthesized cycle rows MUST NOT UUID-match against the
    // canonical kid&rsquo;s actual sponsorships — that would render a
    // canonical kid&rsquo;s sponsor as the recognized owner on every
    // cycle shirt that maps to them. The legacy ChildID text match
    // is the correct identity for cycle records (HSP/BAN-NNN where
    // NNN is the shirt number, distinct from the canonical kid&rsquo;s
    // own ChildID).
    let sponsorship: AirtableSponsorshipRecord['fields'] | null = null;
    const sponsorshipPromise = childId
      ? (async () => {
          try {
            const childIdClause = eq(sponsorshipsTable.childIdLegacy, childId);
            const where =
              isSynthesizedCycleRow || !recordId
                ? childIdClause
                : or(childIdClause, eq(sponsorshipsTable.childId, recordId));
            const rows = await db
              .select()
              .from(sponsorshipsTable)
              .where(where)
              .orderBy(desc(sponsorshipsTable.createdAt))
              .limit(1);
            if (rows[0]) return sponsorshipToAirtableFields(rows[0], childRow);
          } catch {
            // Sponsorship lookup is optional.
          }
          return null;
        })()
      : Promise.resolve(null);

    const [sponsorshipResult, viewerCode, viewerEmail] = await Promise.all([
      sponsorshipPromise,
      getViewerSponsorCode(),
      getViewerEmail(),
    ]);
    sponsorship = sponsorshipResult;

    // Multi-kid identity. If the signed-in email owns ANY Active or
    // Holder sponsorship that links to this kid's record, treat them
    // as the sponsor — even if the cookie's sponsorCode points to a
    // different kid. This is what makes the "family of sponsorships"
    // pattern work: one email, many kids, recognized everywhere.
    let emailMatchedSponsorship: AirtableSponsorshipRecord['fields'] | null = null;
    if (viewerEmail) {
      emailMatchedSponsorship = await findSponsorshipByEmailForChild(
        viewerEmail,
        childId || '',
        {
          shirtNumber,
          canonicalUuid: cycleCanonicalRow?.id ?? null,
          canonicalLegacyId: cycleCanonicalRow?.childId ?? null,
        }
      );
    }

    // A Stay bought with the shirt that was never tied to the number
    // (src/lib/stay-for-number.ts). The viewer holds this number on a
    // $0 row and pays monthly on a row with no kid on it. Without this
    // they read as a holder on their own kid and are asked to sponsor
    // a second time. Nothing is written here: their own claim is read
    // as the paying sponsorship it is.
    if (
      viewerEmail &&
      emailMatchedSponsorship &&
      !(
        emailMatchedSponsorship.Status === 'Active' &&
        Number(emailMatchedSponsorship.MonthlyAmount ?? 0) > 0
      )
    ) {
      try {
        // This page's number, or another number of this same kid that
        // the viewer holds. The kid's roster page and the page of the
        // number on their shirt are one kid, and the report card email
        // and the Your Kids strip both link to the roster page.
        const found = await findStayForKid(viewerEmail, {
          recordId: isSynthesizedCycleRow ? null : recordId,
          shirtNumber,
        });
        const stay = found?.stay;
        if (stay) {
          emailMatchedSponsorship = {
            ...emailMatchedSponsorship,
            Status: 'Active',
            MonthlyAmount: Number(stay.monthlyAmount ?? 0),
            SponsorshipStartDate:
              stay.sponsorshipStartDate ?? emailMatchedSponsorship.SponsorshipStartDate,
          };
        }
      } catch {
        // The look is optional. A failure leaves the holder view.
      }
    }

    // Only trust ChildAge when it looks like a real age. Legacy
    // sponsorships written before the claim-match grade-fallback fix
    // may have "LK", "UK", "P3", etc. stored in this column; rendering
    // those as "Age P3" is the bug we're guarding against here.
    // Numeric-only shape (with optional whitespace) is the accept path.
    const rawAge = sponsorship?.ChildAge;
    let age: string | undefined =
      rawAge && /^\s*\d{1,3}\s*$/.test(rawAge) ? rawAge.trim() : undefined;
    if (!age && child.DateOfBirth) {
      const birthDate = new Date(child.DateOfBirth);
      const today = new Date();
      const years = today.getFullYear() - birthDate.getFullYear();
      const monthDiff = today.getMonth() - birthDate.getMonth();
      age = String(monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate()) ? years - 1 : years);
    }

    const photo = child.ProfilePhoto?.[0]?.url || sponsorship?.ChildPhoto?.[0]?.url;
    // Full gallery — used for the carousel. Falls back to the
    // sponsorship's single ChildPhoto if no ProfilePhoto attached.
    const photoUrls: string[] =
      (child.ProfilePhoto?.map(p => p.url).filter(Boolean) as string[]) ||
      (sponsorship?.ChildPhoto?.map(p => p.url).filter(Boolean) as string[]) ||
      [];

    // Three recognition outcomes for a signed-in visitor on /[N]:
    //
    //   viewerIsSponsor — they own this number AND pay monthly. Show
    //     the full sponsor view (acknowledgment + portal content).
    //   viewerIsHolder  — they own this number but DON'T pay monthly.
    //     Show a welcome-back view with a soft "go monthly" upsell,
    //     NOT the same anonymous "Stay with X for $25/mo" wall the
    //     stranger gets.
    //   neither         — public visitor or signed in but doesn't own
    //     THIS number. Standard public view + claim card + monthly
    //     ask.
    //
    // Identity matching has two paths: cookie's sponsorCode (legacy
    // single-kid path) and cookie's email (multi-kid path — one email
    // can own many numbers).
    const matchedStatus = emailMatchedSponsorship?.Status as string | undefined;
    const sponsorCodeMatches = Boolean(
      viewerCode &&
        sponsorship?.SponsorCode &&
        viewerCode === sponsorship.SponsorCode
    );
    const sponsorCodeMatchActive =
      sponsorCodeMatches && sponsorship?.Status === 'Active';
    const sponsorCodeMatchHolder =
      sponsorCodeMatches && sponsorship?.Status === 'Holder';

    // "Sponsor" for the purpose of this page = Active status AND paying
    // monthly. Two ways this can lie about $0/mo Active sponsorships
    // (comp'd, paused-but-not-cancelled, wire transfer arrangements)
    // if we only check Status:
    //   1. UX bug: composer + notes thread + updates section all render
    //      for the sponsor, they hit send, the API 403s because
    //      /api/sponsor/notes requires monthlyAmount > 0.
    //   2. Model drift: /me KidCard's monthlyOrHolder='monthly' also
    //      requires amount > 0, so /me and /children/[N] would disagree
    //      about who counts as a sponsor.
    // Both fixed by folding the monthly check in here at the definition
    // site. Anyone Active-but-$0 is treated as a Holder for the
    // correspondence + updates surfaces, matching every other place in
    // the app.
    const sponsorCandidateAmount =
      (sponsorCodeMatchActive
        ? Number(sponsorship?.MonthlyAmount ?? 0)
        : 0) ||
      (matchedStatus === 'Active'
        ? Number(emailMatchedSponsorship?.MonthlyAmount ?? 0)
        : 0);
    const viewerIsSponsor = Boolean(
      (sponsorCodeMatchActive || matchedStatus === 'Active') &&
        sponsorCandidateAmount > 0
    );
    const viewerIsHolder =
      !viewerIsSponsor &&
      Boolean(
        sponsorCodeMatchHolder ||
          matchedStatus === 'Holder' ||
          // Active-but-$0 falls back to holder for the render — they
          // still get the reveal, the campus feed, and the awards
          // timeline, they just don't get the correspondence engine.
          sponsorCodeMatchActive ||
          matchedStatus === 'Active'
      );

    // If the signed-in email owns a sponsorship of this kid, THAT row
    // drives the rest of the render: sponsor code, kid display name,
    // monthly amount, sub start date, reveal timestamp. The
    // `sponsorship` loaded above is the kid's newest row regardless of
    // email, so on a kid with two sponsors it is often the other
    // person's. Before this the viewer's own row only won when the
    // kid had no row at all, and the page showed the other sponsor's
    // start date, amount and reassign-reveal state as the viewer's.
    if (emailMatchedSponsorship) {
      sponsorship = emailMatchedSponsorship;
    }

    // The legacy chooser flow (PendingCandidateChildIDs +
    // PendingChoiceAt + a 3-candidate picker) was retired in June 2026
    // when departure became auto-reveal. The admin endpoint now picks
    // ONE replacement for all sponsors of the departing kid, transfers
    // the ShirtNumber, and clears ChildRevealedAt so the RevealOverlay
    // fires on the next visit. The re-reveal reads PreviousChildIDs and
    // LastReassignedAt (already wired into needsReassignReveal below).
    // The chooser compute block and the JSX short-circuit that used it
    // are gone. See core_model.md §0b.

    // Reassignment reveal detection. When this sponsor's sponsorship
    // has LastReassignedAt set AND ChildRevealedAt is empty, the
    // sponsor hasn't yet seen the 'meet your new kid' moment for
    // this transfer. We send a flag + the previous kid's name to the
    // client so it can show the overlay with confetti.
    const needsReassignReveal =
      viewerIsSponsor &&
      !!sponsorship?.LastReassignedAt &&
      !sponsorship?.ChildRevealedAt;
    let previousKidName: string | null = null;
    if (needsReassignReveal && sponsorship?.PreviousChildIDs) {
      const previousIds = sponsorship.PreviousChildIDs
        .split(/\r?\n/)
        .map(s => s.trim())
        .filter(Boolean);
      const mostRecentPreviousId = previousIds[previousIds.length - 1];
      if (mostRecentPreviousId) {
        try {
          const prev = await getChildByChildId(mostRecentPreviousId);
          if (prev) {
            previousKidName = prev.displayName || prev.firstName || null;
          }
        } catch {
          // Best-effort: if the lookup fails we just don't mention
          // the previous kid by name in the overlay.
        }
      }
    }

    return {
      reserved: false as const,
      record_id: recordId,
      child_id: childId || `CHILD-${shirtNumber}`,
      // CORRESPONDENCE identity — where notes, the one-letter cycle,
      // personal updates, and awards actually live. For canonical
      // numbers this IS the page identity; for synthesized cycle rows
      // it's the real kid behind the number. Recognition (who owns
      // this page) keeps using record_id/child_id above; the
      // per-email scoping on threads keeps different numbers' holders
      // separate even though they correspond with the same kid.
      correspondence_record_id: recordId || cycleCanonicalRow?.id || '',
      correspondence_child_id:
        (isSynthesizedCycleRow ? cycleCanonicalRow?.childId : childId) ??
        childId ??
        '',
      display_name: child.DisplayName || `${child.FirstName || 'Child'} ${child.LastInitial || ''}`.trim(),
      first_name: child.FirstName,
      age,
      grade_class: child.GradeClass,
      fun_fact: child.Notes,
      photo_url: photo,
      photo_urls: photoUrls,
      location: sponsorship?.ChildLocation || 'Gulu, Northern Uganda',
      sponsorship_status: sponsorship?.Status,
      // True when a shirt buyer has been matched to this number. Used on the
      // profile page to reframe the CTA from cold acquisition ("Sponsor
      // [name]") to warm retention ("You already gave [name] a month").
      shirt_assigned: Boolean(child.ShirtAssignedAt),
      // True when the current viewer is the verified sponsor of this child.
      // Determined by matching the sponsor_session cookie against the
      // sponsorship record's SponsorCode.
      viewer_is_sponsor: viewerIsSponsor,
      viewer_is_holder: viewerIsHolder,
      // True when the viewer has a valid sponsor_session cookie at
      // all, even if they don't own THIS specific kid. The
      // AlreadySponsoringBanner uses this to hide the "Sponsoring
      // monthly? Sign in" prompt for viewers who are signed in for
      // a different kid — they shouldn't be asked to sign in again.
      viewer_signed_in: Boolean(viewerEmail),
      // Exposed for viewers who can reorder a shirt with this Number
      // (both monthly sponsors and unconverted shirt-holders). The
      // ReorderShirtCard POSTs to /api/sponsor/portal-purchase which
      // verifies the code against the session cookie server-side.
      //
      // On multi-sponsor kids there can be TWO sponsorship rows for
      // this kid — a cookie-loaded row (from sponsorshipPromise) and
      // an email-matched row (this viewer's own). Under the old
      // implementation the exposed code came from `sponsorship`, which
      // resolved to whichever row loaded first — often the co-sponsor's.
      // The client then POSTed the co-sponsor's code and the server
      // 401'd because it didn't match the cookie.
      //
      // Prefer the email-matched row (guaranteed to be THIS viewer's)
      // when it exists, and fall back to the cookie-matched row only
      // when sponsorCodeMatches was true. Never expose an unrelated
      // sponsor's code.
      sponsor_code:
        (viewerIsSponsor || viewerIsHolder)
          ? (
              (emailMatchedSponsorship?.SponsorCode as string | undefined) ??
              (sponsorCodeMatches
                ? (sponsorship?.SponsorCode as string | undefined)
                : undefined)
            )
          : undefined,
      // Surfaced for the impact stats strip in the unified sponsor view.
      // Only populated when this viewer is the verified sponsor, since
      // it's their relationship start date specifically.
      sponsorship_start_date: viewerIsSponsor
        ? (sponsorship?.SponsorshipStartDate as string | undefined)
        : undefined,
      monthly_amount:
        viewerIsSponsor && typeof sponsorship?.MonthlyAmount === 'number'
          ? (sponsorship.MonthlyAmount as number)
          : undefined,
      // Structured intake fields — any may be empty; the page renders each
      // block conditionally so a half-filled profile still looks intentional.
      home_village: child.HomeVillage,
      family_context: child.FamilyContext,
      loves: child.Loves,
      child_quote: child.ChildQuote,
      teacher_name: child.TeacherName,
      teacher_quote: child.TeacherQuote,
      name_meaning: child.NameMeaning,
      student_of_month: child.StudentOfMonth,
      student_of_month_reason: child.StudentOfMonthReason,
      departed_at: child.DepartedAt,
      departure_note: child.DepartureNote,
      // Sponsor/holder-only documents. Gated HERE rather than in the
      // JSX so the URLs never reach the payload for a viewer who
      // isn't entitled to them — the Supabase Storage URLs are
      // public-by-URL, so shipping them to an anon visitor would be
      // the leak, not the render.
      report_cards:
        viewerIsSponsor || viewerIsHolder ? (child.ReportCards ?? []) : [],
      letters: viewerIsSponsor || viewerIsHolder ? (child.Letters ?? []) : [],
      more_photos: viewerIsSponsor || viewerIsHolder ? (child.MorePhotos ?? []) : [],
      needs_reassign_reveal: needsReassignReveal,
      previous_kid_name: previousKidName,
    };
  } catch (error) {
    console.error('[children/page] Error fetching child', {
      shirtNumber,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
});

export async function generateMetadata({ params }: ChildPageProps) {
  const { number } = await params;
  const num = parseInt(number, 10);
  if (isNaN(num)) return { title: 'Number not found' };

  const child = await getChildByShirtNumber(num);
  if (!child) return { title: 'Number not found' };

  if (child.reserved) {
    return {
      title: `Shirt #${number} is reserved`,
      description: `Shirt #${number} is held for a live auction. Its number is connected to a specific child in Northern Uganda. The winner meets that child when the shirt arrives.`,
    };
  }

  // Keep metadata intentionally generic: this URL is sometimes shared before a
  // shirt buyer has opened their shirt, and we don't want a link preview card
  // to spoil the reveal. The child's name and photo only appear in the page
  // body itself — by then the viewer has already chosen to meet them.
  return {
    // noindex (2026-07-16 SEO pass): 300 shirt numbers render
    // near-identical thin HTML here (the content is behind the
    // Hold-to-Meet reveal), which search engines read as mass
    // duplicate content and which can drag the whole domain. The
    // indexable kid surface is /meet/[id] — public, full bio in the
    // HTML, no number to spoil. follow keeps link equity moving
    // through the page.
    robots: { index: false, follow: true },
    // Layout template appends '| Be A Number' — the old literal
    // rendered 'Be A Number · Meet your child | Be A Number'.
    title: 'Meet your kid',
    description:
      'A real Child at the campus in Northern Uganda. Enter your Shirt Number to meet them and keep their story going for $25/month.',
    openGraph: {
      title: 'Be A Number',
      description:
        'A real Child at the campus in Northern Uganda. Enter your Shirt Number to meet them.',
      images: undefined,
    },
    twitter: {
      card: 'summary',
      title: 'Be A Number',
      description:
        'A real Child at the campus in Northern Uganda. Enter your Shirt Number to meet them.',
    },
  };
}

export default async function ChildProfilePage({ params, searchParams }: ChildPageProps) {
  const { number } = await params;
  const sp = searchParams ? await searchParams : {};
  const isGiftReveal = sp?.gift === 'true' || sp?.gift === '1';
  const gifterFromQuery = (sp?.from || '').toString().trim().slice(0, 80);
  // Smart back-link. When the visitor arrived from /me (KidCard link
  // sets ?back=me), the top back-link returns to /me instead of /.
  // Any other value falls through so a shared /children/[N] URL from
  // outside doesn't lie about where "back" goes.
  const backTarget = sp?.back === 'me'
    ? { href: '/me', label: 'Back to My Campus' }
    : { href: '/', label: 'Back to home' };
  /** True for the redirect from the magic-link callback — used to
      switch the Holder/Sponsor view copy from "Welcome back" to
      "You own #N now" on the first sign-in. The flag only lasts for
      this single render; subsequent navigations don't carry it. */
  const justSignedIn = sp?.just_signed_in === '1';
  const metInEmail = sp?.met === '1';
  const justReordered = sp?.repeat_order === '1';
  const num = parseInt(number, 10);

  // A number the shirts have not reached (or one still being printed)
  // shows the locked page, before any kid data is read.
  if (!isNaN(num)) {
    const lock = await getNumberLock(num);
    if (lock.state !== 'open') return <LockedNumber lock={lock} />;
  }

  // Treat non-numeric input the same as "not found" — show the friendly page,
  // not a hard 404 that makes people think the site is broken.
  const child = !isNaN(num) ? await getChildByShirtNumber(num) : null;

  // Instead of a 404, show a warm "not found" view. Someone may have typed
  // the wrong number, or this shirt number hasn't been assigned yet.
  if (!child) {
    return (
      <div className="min-h-screen bg-[#FFF8F0]">
        <BANNavigation currentPath={'/children/' + number} />

        <main className="max-w-3xl mx-auto px-5 py-16 md:py-24">
          <Link
            href={backTarget.href}
            className="inline-flex items-center gap-2 min-h-6 text-sm text-[#aaa] hover:text-[#D4A843] transition-colors mb-10"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
            </svg>
            {backTarget.label}
          </Link>

          <div className="text-center mb-16">
            <h1
              className="text-4xl md:text-5xl text-[#0d0d0d] mb-4"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              {isNaN(num) ? (
                <>A Number is digits only</>
              ) : (
                <>We don&rsquo;t have a #{number} yet</>
              )}
            </h1>

            <p className="text-lg text-[#666] leading-relaxed max-w-xl mx-auto mb-4">
              {isNaN(num) ? (
                <>
                  &ldquo;{number}&rdquo; has letters in it. The Number on the back of
                  your Shirt is digits, like 22 or 147. Go back and type the digits.
                </>
              ) : (
                <>
                  Double-check your Shirt tag. The Number is printed on the back.
                  If you&rsquo;re sure it&rsquo;s #{number}, reach out and we&rsquo;ll sort it out.
                </>
              )}
            </p>

            <p className="text-[#999] mb-10">
              <a href="mailto:Kevin@beanumber.org" className="text-[#D4A843] hover:underline">Kevin@beanumber.org</a>
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href="/shirts"
                className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-8 hover:bg-[#c49a3a] transition-colors"
              >
                Browse shirts
              </Link>
              <Link
                href="/"
                className="inline-block bg-white border border-[#e8e0d4] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-8 hover:bg-[#f5f0e8] transition-colors"
              >
                Back to home
              </Link>
            </div>
          </div>

          {/* How the number works — gives the page substance and context
              for people who landed here without a shirt. */}
          <div className="bg-white border border-[#e8e0d4] p-8 md:p-10 mb-12">
            <h2
              className="text-2xl text-[#0d0d0d] mb-4"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              How the number works
            </h2>
            <p className="text-[#666] leading-relaxed mb-4">
              Every Be A Number shirt has a unique number on the back.
              That number belongs to a real kid at our campus in Omoro District, Northern Uganda.
              When you enter it here, you meet them: their name, their face, their story.
            </p>
            <p className="text-[#666] leading-relaxed">
              Your $25 gets you the shirt and starts their year at the campus: school,
              meals, medical care. Continue at $25/month to finish their year and stay connected:
              a monthly campus newsletter, photos, letters from the kid on your shirt in their
              own handwriting, and a year-end report card.
            </p>
          </div>

          {/* Don't have a shirt yet? — conversion path for curious visitors. */}
          <div className="text-center">
            <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.2em] mb-3">
              Don&rsquo;t have a shirt yet?
            </p>
            <h2
              className="text-2xl md:text-3xl text-[#0d0d0d] mb-4"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              Get one. Meet your kid.
            </h2>
            <p className="text-[#666] leading-relaxed max-w-lg mx-auto mb-8">
              One design. Four colors. Heavyweight cotton, printed to order.
              Every shirt starts a child&rsquo;s year at the campus: school, meals, medical care.
            </p>
            <Link
              href="/shirts"
              className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-10 hover:bg-[#c49a3a] transition-colors"
            >
              Shop the collection
            </Link>
          </div>
        </main>

        <BANFooter />
      </div>
    );
  }

  // Reserved-for-auction numbers get a dedicated view. The Child record exists
  // in Airtable only to hold the number, so we don't expose a profile.
  if (child.reserved) {
    return (
      <div className="min-h-screen bg-[#FFF8F0]">
        <BANNavigation currentPath={'/children/' + number} />

        <main className="max-w-3xl mx-auto px-5 py-16 md:py-24">
          <Link
            href={backTarget.href}
            className="inline-flex items-center gap-2 min-h-6 text-sm text-[#aaa] hover:text-[#D4A843] transition-colors mb-10"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
            </svg>
            {backTarget.label}
          </Link>

          <div className="text-center">
            <div className="inline-block bg-white border border-[#e8e0d4] px-6 py-3 mb-8">
              <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843]">
                Reserved
              </span>
            </div>

            <h1
              className="text-4xl md:text-5xl text-[#0d0d0d] mb-4"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              Shirt #{number} is reserved
            </h1>

            <p className="text-lg text-[#666] leading-relaxed max-w-xl mx-auto mb-10">
              This number is held for a future live auction. Its number is connected to
              a specific child in Northern Uganda. The winning bidder meets that
              child when the shirt arrives, and their profile appears here once the
              shirt ships.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href="/shirts"
                className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-8 hover:bg-[#c49a3a] transition-colors"
              >
                Shop shirts
              </Link>
              <Link
                href="/"
                className="inline-block bg-white border border-[#e8e0d4] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-8 hover:bg-[#f5f0e8] transition-colors"
              >
                Meet the children
              </Link>
            </div>
          </div>
        </main>

        <BANFooter />
      </div>
    );
  }

  const displayName = child.display_name || child.first_name || 'Child';
  const firstName = child.first_name || displayName.split(' ')[0] || 'them';
  // A number a group paid for gets a thank-you card in place of the
  // anon sponsor strip (src/lib/number-dedications.ts).
  const dedication = dedicationForNumber(Number(number));
  const photoUrl = child.photo_url || '/images/child-placeholder.jpg';

  // Detect iOS/Android UA server-side so the mobile smart-open banner
  // renders with no hydration flash. Returns null on desktop and the
  // banner isn't included in the tree at all. See MobileAppBanner.tsx.
  const uaHeader = (await headers()).get('user-agent');
  const mobilePlatform = detectPlatform(uaHeader);

  // True if ANY of the structured intake fields are populated. When none
  // are, we fall back to the legacy Notes prose so older records still
  // render something human rather than an empty scaffold.
  const hasStructured = Boolean(
    child.home_village ||
    child.family_context ||
    child.loves ||
    child.child_quote ||
    child.teacher_quote
  );

  // Memo §2 one-tap + May 2026 stockpile model:
  //
  // Resolve the visitor's buyer identity from the ban_buyer_session
  // cookie. Two consumers use this:
  //
  //   1. SponsorButton — prefills checkout with the buyer's saved
  //      payment method so tapping "sponsor this kid" is one tap.
  //   2. ClaimMatchCard — renders for Shirt + Stay buyers who haven't
  //      yet claimed any child. Their first /[number] visit becomes
  //      the match event: the page detects the unbound subscription,
  //      a confirm card asks "is this your kid?", a tap creates the
  //      Sponsorship + sponsor code and reloads the page in sponsor
  //      mode.
  //
  // Under the stockpile model, Donations no longer have a Child link
  // at checkout, so we no longer require buyer→child match in code.
  // The match decision moves entirely to the buyer's explicit tap.
  // ── Parallel data fetches ─────────────────────────────────────────
  // Three independent data dependencies — buyer context, sponsor
  // portal data, and campus newsletters — used to await in series,
  // which meant kid-page render time = sum(each). Promise.all-ing
  // brings the total to max(each) and shaves hundreds of ms off the
  // mobile load. The biggest single perf win available on this page
  // without restructuring queries.
  // Viewer email used both by the notes-thread fetch and by any
  // future per-sponsor query. Resolved before Promise.all so the
  // notes fetch can be included as a fourth peer.
  const viewerEmailForThread = await getViewerEmail();

  // The reorder card is for whoever HOLDS this number. A sponsor who
  // holds a different number, or a co-sponsor of a kid whose number is
  // someone else's, does not get it here (src/lib/reorder-number.ts;
  // the route checks again before any charge). A failed read hides the
  // card: no card is better than one that takes an order it will refuse.
  let viewerCanReorder = false;
  if (child.viewer_is_sponsor && viewerEmailForThread && !isNaN(num)) {
    try {
      const holding = await numberHolding(viewerEmailForThread, num);
      viewerCanReorder = canReorderNumber({
        pageNumber: num,
        heldByViewer: holding.held,
        claimedByOther: holding.claimedByOther,
      });
    } catch (err) {
      console.warn('[kid page] reorder check failed:', err);
    }
  }

  // Christmas card box (ChristmasGiftCard): the holder or a sponsor of
  // this number writes the kid a card; signed-out visitors get a
  // sign-in link; anyone signed in for a different number gets none.
  let christmasCardState: ChristmasCardState = 'none';
  if (!child.departed_at && christmasIsOpen()) {
    if (
      (child.viewer_is_sponsor || child.viewer_is_holder) &&
      viewerEmailForThread &&
      child.correspondence_record_id
    ) {
      const sent = await hasSentChristmasCard({
        sponsorEmail: viewerEmailForThread,
        childRecordId: child.correspondence_record_id,
        year: CHRISTMAS.year,
      }).catch(() => false);
      christmasCardState = sent ? 'sent' : 'write';
    } else if (!child.viewer_signed_in) {
      christmasCardState = 'signin';
    }
  }

  const [
    buyerBundle,
    portalData,
    recentNewsletters,
    sotmAwards,
    noteThread,
    viewerWriteStatus,
  ] = await Promise.all([
      // correspondence_record_id: on cycle pages record_id is '' and
      // the old guard silently killed the ClaimMatchCard for Shirt +
      // Stay buyers whose shirt carries a cycle number — which is
      // every shirt in the active batch. The id is only used as a
      // resolved-kid guard here.
      resolveBuyerBundle(child.viewer_is_sponsor, child.correspondence_record_id),
      // Portal data (personal updates) belongs to the REAL kid — on
      // cycle pages that's the canonical kid behind the number, not
      // the synthesized identity. correspondence_* is identical to
      // record_id/child_id on canonical pages, so this is a no-op
      // there.
      resolvePortalData({
        viewer_is_sponsor: child.viewer_is_sponsor,
        record_id: child.correspondence_record_id,
        child_id: child.correspondence_child_id,
      }),
      child.departed_at
        ? Promise.resolve<CampusNewsletterEntry[]>([])
        : getRecentCampusNewsletters(),
      // Awards timeline is sponsor-gated so we only fetch when the
      // viewer will actually see it. Zero-cost path for cold visitors
      // AND for departed kids (whose timeline isn't rendered — the
      // relationship has a different frame there). Kept in sync with
      // the same-shape newsletter gate two lines above. Awards belong
      // to the real kid → correspondence identity.
      !child.departed_at &&
      (child.viewer_is_sponsor || child.viewer_is_holder) &&
      child.correspondence_record_id
        ? getSotmHistoryForChild(child.correspondence_record_id)
        : Promise.resolve<SotmHistoryEntry[]>([]),
      // Note thread — same gate as awards. Only pulls messages sent
      // BY THIS viewer's email, so a sponsor doesn't see another
      // sponsor's thread with the same kid — including the holder of
      // a DIFFERENT number that maps to the same canonical kid.
      !child.departed_at &&
      (child.viewer_is_sponsor || child.viewer_is_holder) &&
      child.correspondence_record_id &&
      viewerEmailForThread
        ? getNoteThreadForSponsorAndChild({
            sponsorEmail: viewerEmailForThread,
            childRecordId: child.correspondence_record_id,
          })
        : Promise.resolve<NoteThreadEntry[]>([]),
      // One-letter-included cycle status for shirt-holders. The kid
      // page's PenpalBox uses this to decide whether to render the
      // composer for a holder (viewerState = 'holder' + cycle
      // available) or route them to the upgrade card (cycle used).
      // Only meaningful when the viewer is a holder AND we know their
      // email — for everyone else the result is unused. Cheap enough
      // (a single indexed row lookup by sponsor email + child) that
      // we always issue it when we have both inputs; the read is
      // dropped downstream if the viewer isn't a holder.
      !child.departed_at &&
      child.viewer_is_holder &&
      child.correspondence_record_id &&
      viewerEmailForThread
        ? getViewerWriteStatus({
            sponsorEmail: viewerEmailForThread,
            // Canonical kid for the message-history check; the PAGE
            // identity (cycle legacy id) for the sponsorship match,
            // so a #70 holder's row (HSP/BAN-070) is found.
            childRecordId: child.correspondence_record_id,
            childIdLegacy: child.child_id ?? null,
          })
        : Promise.resolve<ViewerWriteStatus>('none'),
    ]);
  const holderCycleAvailable = viewerWriteStatus === 'holder_available';
  const { buyerContext, showClaimCard } = buyerBundle;
  const buyerHint = buyerContext
    ? { customerId: buyerContext.customerId, email: buyerContext.email }
    : null;

  // Treat cookie-identified buyers as "has a shirt." child.shirt_assigned
  // used to be a fallback here, but under the May 2026 stockpile model
  // we no longer write ShirtAssignedAt to the Child record, so on new
  // buyers it's always false — and on kids like Naume (#1) that pre-
  // date the stockpile model it's stuck legacy-true, which meant EVERY
  // anon visitor to Naume's page got treated as a buyer and hit with
  // the ClaimGate ("You bought #1. Claim it.") over a blurred kid
  // page. Kevin flagged this 2026-07-08. The anon strip at the top of
  // the page ("Have a Be A Number shirt? Sign in to claim your
  // number") already does the sign-in ask cleanly, so we drop the
  // legacy fallback and rely on the buyer cookie only.
  const viewerLooksLikeBuyer = Boolean(buyerContext);

  return (
    <div className="min-h-screen bg-[#FFF8F0]">
      {/* Mobile smart-open banner — additive. On iOS/Android UAs we
          render a slim banner at the top offering to open the app
          (universal link fires if installed, App Store hop with a
          deferred-link stamp if not). No-op on desktop, no-op if the
          user dismissed it within 24h. Never intercepts the reveal
          flow — the web experience continues to work if the banner
          is ignored. See docs/claude/architecture.md §"Deep linking".

          KILLSWITCH: gated on MOBILE_APP_LIVE=1 until the app is
          actually published. The web-side banner was promising an
          install experience users couldn't complete, which is worse
          than not offering it at all. Set MOBILE_APP_LIVE=1 in the
          Vercel env after App Store + Play approval and the banner
          returns without a code change. Kevin 2026-07-08. */}
      {mobilePlatform && process.env.MOBILE_APP_LIVE === '1' ? (
        <MobileAppBanner
          shirtNumber={Number(number)}
          kidFirstName={firstName}
          platform={mobilePlatform}
        />
      ) : null}

      {/* Silently flip the sponsor's ChildRevealedAt if they're logged in
          and this number matches their assignment. Renders nothing. */}
      <RevealBeacon number={Number(number)} />

      <BANNavigation currentPath={'/children/' + number} />

      {/* Your kids strip — appears at the top of every kid page for
          signed-in users who own 2+ kids. Turns this kid page into a
          navigation surface for the rest of their family, so they
          don't have to bounce through /me to switch between kids. */}
      <YourKidsStrip excludeShirtNumber={Number(number)} />

      {/* Old top-of-page banner deleted 2026-07-08. Kevin: too many
          sign-in surfaces stacked. The consolidated ask lives in the
          slim strip below the breadcrumb (viewer-state strip, anon
          branch), which now covers both monthly-sponsors-on-new-
          device AND shirt-holders in one line and picks up the same
          gold shimmer treatment. */}

      {/* Departure now uses auto-reveal (June 2026, core_model.md
          §0b). The old 3-card chooser short-circuit lived here; it
          was replaced by the RevealOverlay's reassignment branch
          which fires when LastReassignedAt is set and
          ChildRevealedAt is empty. Same magic, no picking. */}
      <main className="max-w-5xl mx-auto px-5 py-6 md:py-16">
        {/* Breadcrumb — points at wherever the visitor came from
            (query param ?back=me → /me, otherwise home). */}
        <Link
          href={backTarget.href}
          className="inline-flex items-center gap-2 min-h-6 text-sm text-[#aaa] hover:text-[#D4A843] transition-colors mb-8"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
          </svg>
          {backTarget.label}
        </Link>

        {/* ── Sponsor-intent runner ───────────────────────────────
            Completes the anon "$25/mo button → magic link → Stripe"
            funnel: when the URL carries ?intent=sponsor (appended by
            the recover callback), this client component auto-POSTs
            create-sponsor-checkout and redirects. Mounted only for
            signed-in viewers who are NOT already this kid's sponsor;
            renders nothing without the intent param. */}
        {!child.departed_at &&
          child.viewer_signed_in &&
          !child.viewer_is_sponsor &&
          child.correspondence_record_id &&
          child.child_id && (
            <SponsorIntentRunner
              firstName={firstName}
              shirtNumber={Number(number)}
              childRecordId={child.correspondence_record_id}
              childId={child.child_id}
              childDisplayName={displayName}
            />
          )}

        {/* Stockpile model claim card. Renders when the visitor has a
            ban_buyer_session cookie tied to a Shirt + Stay subscription
            AND no Sponsorship is bound to that buyer yet. Tapping
            "claim {firstName}" creates the Sponsorship server-side,
            drops a sponsor_session cookie, and reloads the page in
            authenticated sponsor mode. This is THE match event under
            the new model — the buyer's first visit to /[number] for
            the kid on the back of their shirt. */}
        {showClaimCard && (
          <ClaimMatchCard
            shirtNumber={Number(number)}
            firstName={firstName}
          />
        )}

        {/* Memo §11: gift recipient frame. Renders when the URL has
            ?gift=true (sent by the gift card email). Sets the emotional
            tone before the photo + name + bio. */}
        {isGiftReveal && (
          <div className="mb-8 md:mb-10 bg-white border-2 border-[#D4A843]/40 px-6 py-5 md:px-8 md:py-6 text-center">
            <p className="text-xs font-bold uppercase tracking-[0.3em] text-[#D4A843] mb-2">
              A gift for you
            </p>
            <p
              className="text-xl md:text-2xl text-[#0d0d0d] leading-snug"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              {gifterFromQuery
                ? `${gifterFromQuery} sponsored a child in your honor.`
                : 'Someone sponsored a child in your honor.'}
            </p>
            <p className="text-sm text-[#666] mt-2">
              Their first month at the campus is supported.
              You&rsquo;ll meet them below.
            </p>
          </div>
        )}

        <ReassignReveal
          needsReveal={!!child.needs_reassign_reveal}
          shirtNumber={Number(number)}
          newChildName={displayName}
          previousChildName={child.previous_kid_name ?? null}
        >
        <RevealOverlay
          shirtNumber={Number(number)}
          childName={displayName}
          // Skip the Hold-to-Meet gate for anyone who already sponsors
          // or holds this kid. They know who this is; forcing them
          // through the reveal on their own kid reads as broken.
          // Cold visitors (viewer_is_sponsor === false AND
          // viewer_is_holder === false) still get the full reveal
          // moment on first visit per the number-is-identity model,
          // unless they came from an email that already named the kid
          // (?met=1; Kevin, 2026-12-04).
          skipReveal={!!child.viewer_is_sponsor || !!child.viewer_is_holder || metInEmail}
        >
        {/* Centered hero: photo on top, everything (name, meaning, globe,
            location, age/grade) stacked centered below. Pulls the eye
            into a single reading lane instead of zigzagging between
            two columns. max-w-xl keeps the photo a portrait crop rather
            than a wide cinematic. */}
        <div className="max-w-xl mx-auto">
          {/* Photo */}
          <div className="aspect-[4/4] md:aspect-[4/5] bg-[#f5f0e8] border border-[#e8e0d4] overflow-hidden relative">
            {child.photo_urls && child.photo_urls.length > 1 ? (
              <div className="w-full h-full overflow-x-auto snap-x snap-mandatory flex">
                {child.photo_urls.map((url, i) => (
                  <div
                    key={url + i}
                    className="w-full h-full flex-shrink-0 snap-center relative"
                    style={{ scrollSnapAlign: 'center' }}
                  >
                    <Image
                      src={url}
                      alt={`${displayName}, photo ${i + 1}`}
                      fill
                      sizes="(max-width: 768px) 100vw, 50vw"
                      className="object-cover object-[center_top]"
                      priority={i === 0}
                    />
                  </div>
                ))}
              </div>
            ) : photoUrl.startsWith('http') ? (
              <Image
                src={photoUrl}
                alt={displayName}
                fill
                sizes="(max-width: 768px) 100vw, 50vw"
                // Bias the crop toward the top of the frame so faces
                // stay in view when the source photo has more torso
                // than headroom. Fixes Amarorwot (#53) and any other
                // kid whose photo was framed with the face high.
                className="object-cover object-[center_top]"
                priority
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <div className="text-center">
                  <div className="text-6xl mb-3 opacity-40">👤</div>
                  <p className="text-[#aaa] text-sm">Photo coming soon</p>
                </div>
              </div>
            )}
            {/* Photo count indicator — small chip in the corner when
                there's a carousel. Tells the viewer to scroll. */}
            {child.photo_urls && child.photo_urls.length > 1 && (
              <div className="absolute bottom-3 left-3 inline-flex items-center gap-1 bg-white/95 backdrop-blur-sm text-xs text-[#666] px-2 py-1 pointer-events-none">
                <span aria-hidden>↔</span>
                {child.photo_urls.length} photos
              </div>
            )}
            {/* Shirt number badge */}
            <div className="absolute top-5 right-5 bg-white/90 backdrop-blur-sm px-4 py-2">
              <span className="text-sm font-bold text-[#D4A843]">#{number}</span>
            </div>
          </div>

          {/* Details — centered text column under the photo. */}
          <div className="flex flex-col items-center text-center pt-6 md:pt-8">
            {/* Departure banner — when the kid is no longer at the
                campus. Under the auto-reveal model (core_model.md §0b,
                June 2026), this state is transient: the admin marks
                the kid as departed, the system auto-picks a
                replacement and transfers the ShirtNumber, and the
                sponsor lands on the new kid via the RevealOverlay on
                next visit. A sponsor seeing THIS banner means admin
                marked the kid departed but hasn&rsquo;t run auto-reveal
                yet — copy reflects that.
                Visitors who aren&rsquo;t the sponsor see a quieter
                acknowledgment. No &ldquo;pick a kid&rdquo; CTA: humans don&rsquo;t
                pick, the Number picks. */}
            {child.departed_at && (
              <div className="mb-4 p-5 border border-[#D4A843] bg-[#fffaf0] text-left w-full">
                <p className="text-xs font-bold uppercase tracking-[0.3em] text-[#D4A843] mb-2">
                  No longer at the campus
                </p>
                <p
                  className="text-xl md:text-2xl text-[#0d0d0d] leading-snug mb-2"
                  style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
                >
                  {firstName} has moved on.
                </p>
                {(child.viewer_is_sponsor || child.viewer_is_holder) ? (
                  <p className="text-sm text-[#666] leading-relaxed mb-3">
                    Your Number, #{number}, is being
                    reassigned to a new kid at the campus. We&rsquo;ll
                    email you when they&rsquo;re ready to meet.
                  </p>
                ) : (
                  <p className="text-sm text-[#666] leading-relaxed mb-3">
                    {firstName}&rsquo;s record stays here because their
                    story matters. Their Number now belongs to another
                    kid at the campus.
                  </p>
                )}
                {child.departure_note && (
                  <p
                    className="mt-4 pt-3 border-t border-[#e8e0d4] text-xs text-[#888] leading-relaxed italic whitespace-pre-wrap"
                    style={{ fontFamily: 'var(--font-lora), serif' }}
                  >
                    A note about {firstName}: {child.departure_note}
                  </p>
                )}
              </div>
            )}
            {/* Student of the month badge — set when Simon nominates
                + Kevin approves via /admin/sotm. Sits above the name
                so it's the first thing a sponsor sees. Empty
                StudentOfMonth = no badge. The reason text renders
                below as an italic citation. */}
            {!child.departed_at && child.student_of_month && (
              <div className="mb-3 flex flex-col items-center">
                <p className="inline-flex items-center gap-1.5 bg-[#D4A843] text-[#0d0d0d] text-xs font-bold uppercase tracking-wider px-3 py-1.5">
                  <span aria-hidden>★</span>
                  Student of the Month
                  {child.grade_class && isGradeCode(child.grade_class) && (
                    <>
                      {' '}·{' '}
                      {gradeLabelForSponsor(child.grade_class as GradeCode)}
                    </>
                  )}
                  {' '}·{' '}
                  {child.student_of_month}
                </p>
                {child.student_of_month_reason && (
                  <p
                    className="mt-2 text-sm text-[#666] italic leading-snug max-w-md"
                    style={{ fontFamily: 'var(--font-lora), serif' }}
                  >
                    &ldquo;{child.student_of_month_reason}&rdquo;
                  </p>
                )}
              </div>
            )}
            <h1
              className="text-4xl md:text-5xl text-[#0d0d0d] mb-2 text-center"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              {displayName}
            </h1>

            {/* Cultural meaning of the kid's Acholi/Luo name. Small italic
                line directly under their name — gives sponsors something to
                remember and share. */}
            {child.name_meaning && (
              <p
                className="text-base md:text-lg text-[#888] italic mb-4 leading-snug"
                style={{ fontFamily: 'var(--font-lora), serif' }}
              >
                {child.name_meaning}
              </p>
            )}

            {/* Geographic anchor — sits directly under the name to fill
                the right column on desktop (kept the column from going
                empty next to a tall photo). Generic info, safe outside
                ClaimGate. Collapsed pill → click expands to map + Uganda
                context. */}
            <LocationBlock />

            {/* Presence — Omoro is UTC+3, and this line knows what
                time it is there right now. "It's 2:40 in the
                afternoon in Omoro — Sunday is probably on the pitch
                about now." A photo says the kid exists; this says
                the kid is existing at this exact moment, seven time
                zones away. The page is force-dynamic, so the line is
                computed fresh per request and reads differently
                morning vs night, weekday vs Sunday (letter day).
                Skipped for departed kids — the memorial frame is
                past tense. */}
            {!child.departed_at && (
              <p
                className="mt-4 text-sm text-[#888] italic leading-snug max-w-md"
                style={{ fontFamily: 'var(--font-lora), serif' }}
              >
                {kidPresenceLine(firstName)}
              </p>
            )}

          </div>
        </div>

        <div className="max-w-xl mx-auto mt-10 md:mt-12">
        {/* ── Viewer-state strip ──────────────────────────────────
            Kevin, 2026-12-23: under the kid's photo and name, so the
            kid opens the page (it sat above the photo from 2026-07-08,
            and before that below the bio). Three variants share
            the same slim horizontal treatment (border-y hairline,
            single line, right-aligned action link).
            Skipped for departed kids so the memorial page frame
            stays clean. */}
        {!child.departed_at && dedication && (
          <AnonStripShimmer
            shirtNumber={Number(number)}
            skipReveal={!!child.viewer_is_sponsor || !!child.viewer_is_holder || metInEmail}
          >
            <NumberDedicationCard
              dedication={dedication}
              shirtNumber={Number(number)}
              showClaimLink={!child.viewer_signed_in}
            />
          </AnonStripShimmer>
        )}
        {!child.departed_at && (
          child.viewer_is_sponsor ? (
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 py-3 border-y border-[#e8e0d4] mb-8">
              <div>
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mr-3">
                  {justSignedIn ? 'Welcome' : 'Signed in'}
                </span>
                <span className="text-[15px] text-[#555]">
                  You&rsquo;re {firstName}&rsquo;s sponsor. Thank you.
                </span>
              </div>
              <Link
                href="/me"
                className="text-sm font-bold text-[#D4A843] hover:underline whitespace-nowrap"
              >
                Your campus &rarr;
              </Link>
            </div>
          ) : child.viewer_is_holder ? (
            /* Holder strip. Until 2026-12-08 it only said the number
               was theirs: the holder, signed in on their own kid's
               page, met no $25 ask until far below the photo and bio.
               The ask now rides the strip, quiet, beside the way to
               their campus. A number a group holds (dedication) gets
               no ask here. */
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 py-3 border-y border-[#e8e0d4] mb-8">
              <div>
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mr-3">
                  {justSignedIn ? 'You own this number' : 'Signed in'}
                </span>
                <span className="text-[15px] text-[#555]">
                  {justSignedIn
                    ? `#${number} is yours. ${firstName} too.`
                    : `Welcome back. ${firstName} is yours.`}
                  {!dedication && child.correspondence_record_id && child.child_id
                    ? ' $25 a month is how you stay.'
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-x-4 gap-y-2 flex-wrap flex-shrink-0">
                {!dedication && child.correspondence_record_id && child.child_id && (
                  <PenpalBoxSponsorCta
                    firstName={firstName}
                    childRecordId={child.correspondence_record_id}
                    childId={child.child_id}
                    childDisplayName={displayName}
                    variant="holder"
                    pageNumber={Number(number)}
                    compact
                  />
                )}
                <Link
                  href="/me"
                  className="text-sm font-bold text-[#D4A843] hover:underline whitespace-nowrap"
                >
                  Your campus &rarr;
                </Link>
              </div>
            </div>
          ) : dedication ? null : (
            /* Anon strip — 2026-07-12 rebuild. Serves TWO audiences in
               one surface instead of only speaking to returning sponsors:
                 - Cold visitor (came from a shared link, hasn't heard
                   of BAN): sees the sponsorship pitch ("Sponsor {Kid}
                   for $25/mo") with a gold Start-with-a-shirt CTA.
                 - Returning sponsor / shirt-holder on a new device:
                   sees "Already a sponsor? Sign in" as a secondary
                   link below the primary ask.
               Previously the strip led with "Sign in to your view"
               and assumed the visitor was a known sponsor. Cold
               visitors got nothing at the top of the page and had to
               scroll past the bio to find the $25/mo pitch buried
               inside PenpalBox.

               Shimmer removed on this variant: adding a price to the
               message made the shimmer read as marketing polish, not
               a warm nudge. AnonStripShimmer wrapper stays because
               it also hides the strip during the reveal moment — the
               opacity gate is what keeps the strip from bleeding
               through the RevealOverlay curtain on first visit. */
            <AnonStripShimmer shirtNumber={Number(number)} skipReveal={metInEmail}>
            <div className="py-3 md:py-4 border-y border-[#e8e0d4] mb-8">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 md:gap-6">
                <div className="text-[15px] leading-snug text-[#333]">
                  <span className="font-bold text-[#0d0d0d]">
                    Sponsor {firstName} for $25/mo.
                  </span>{' '}
                  <span className="text-[#555]">
                    Supports a full school day at the campus, and you
                    get letters back.
                  </span>
                </div>
                {/* Wrap allows the primary CTA + secondary link to stack
                    vertically on very narrow screens (iPhone SE, older
                    Android) where the two side-by-side would overflow
                    the ~280px content column. On roomier phones they
                    stay on one line. Each child keeps whitespace-nowrap
                    so the button label and link phrase don't fracture
                    mid-word. */}
                <div className="flex items-center gap-x-4 gap-y-2 flex-wrap flex-shrink-0">
                  {/* Primary CTA — SIGN IN (Kevin, 2026-07-16). The
                      realistic anon visitor on /[N] already owns the
                      shirt with this Number — they bought it, read the
                      number off the back, and typed it in. Telling
                      that person to "Start with a shirt" was backwards,
                      and until they sign in we can't tell a monthly
                      sponsor from a holder from a stranger. Sign-in is
                      the gate for all three: sponsors get their view
                      back, holders get the one-tap upgrade, new
                      claimers take the number. Sponsorship itself is
                      session-gated (non-negotiable #4), so this IS the
                      sponsor path. */}
                  {/* Label history: 'Sign in to sponsor' read as a
                      payment commitment (Kevin, 2026-07-16) → neutral
                      'Sign in'. Then claim-first (Kevin, 2026-07-18):
                      'Sign in' reads as members-only to the cash /
                      farmers-market buyer who has never given us an
                      email — and BAN has no separate sign-up; the
                      first walk through the door creates you.
                      /signin?n=N opens with 'Make your Number yours'
                      and reassures returning users it's the same
                      door, so this button can speak to the realistic
                      visitor: the person holding the shirt. */}
                  <Link
                    href={`/signin?n=${number}`}
                    className="inline-block whitespace-nowrap bg-[#D4A843] text-[#0d0d0d] hover:bg-[#c49a3a] font-bold uppercase tracking-wider text-xs py-2.5 px-4 transition-colors"
                  >
                    Claim your Number &rarr;
                  </Link>
                  {/* Secondary — genuinely cold visitors (shared link,
                      no shirt). A NEW shirt carries its own Number and
                      its own kid, not this one, so the copy stays
                      honest about what /shirts is. */}
                  <Link
                    href="/shirts"
                    className="inline-block py-1 text-xs whitespace-nowrap text-[#666] hover:text-[#D4A843] hover:underline"
                  >
                    No shirt yet?{' '}
                    <span className="font-bold">Start with a shirt</span>
                  </Link>
                </div>
              </div>
            </div>
            </AnonStripShimmer>
          )
        )}
        </div>

        {/* ── Christmas ask, under the kid ──
            Kevin, 2026-12-23: the kid comes first. The photo, name and
            place open the page, and the present ask sits right under
            them (it was above the photo from 2026-12-03, which pushed
            the kid a full phone screen down). Still INSIDE the reveal
            gate: it says the kid's name, and a first-time visitor must
            not see the name before Hold-to-Meet. The write-a-card box
            stays lower on the page (part="card"). */}
        {!child.departed_at && christmasIsOpen() && (
          <div className="max-w-xl mx-auto mt-10 md:mt-12">
            <ChristmasGiftCard
              part="ask"
              shirtNumber={Number(number)}
              firstName={firstName}
              year={CHRISTMAS.year}
              amounts={CHRISTMAS.amounts}
              perKidCost={CHRISTMAS.perKidCost}
              customMin={CHRISTMAS.customMin}
              customMax={CHRISTMAS.customMax}
              closesOnLabel={christmasClosesLabel()}
              designation={CHRISTMAS.designation}
              cardState={christmasCardState}
              childRecordId={child.correspondence_record_id}
              childIdLegacy={child.child_id ?? null}
            />
          </div>
        )}
        {/* ── Below the photo+intro grid: bio on the left, CTA on the right.
            Same 2-column rhythm as the intro grid above it. Deep read
            and conversion ask sit side-by-side on desktop; stacks on
            mobile.

            ClaimGate wraps this whole section. For buyers who haven't
            claimed yet, after the reveal animation completes, the
            gate blurs everything inside and overlays a "Claim it"
            panel. For everyone else (recognized sponsors/holders,
            cold visitors, claimed-or-dismissed buyers) the gate
            short-circuits to passthrough — children render with no
            wrapping element at all. */}
        <ClaimGate
          shirtNumber={Number(number)}
          firstName={firstName}
          viewerLooksLikeBuyer={viewerLooksLikeBuyer}
          viewerIsRecognized={Boolean(
            child.viewer_is_sponsor || child.viewer_is_holder
          )}
        >
        {/* ── Personal details block. Lives inside ClaimGate so a
            buyer who hasn't claimed sees only the photo + name above
            the gate; everything personal about the kid (age, grade,
            their own quote, family context, what they love) stays
            blurred until they claim or hit Maybe later. The blur is
            the conversion lever — the gate says "you bought this
            kid, claim them to read who they are." */}
        <div className="mt-10 md:mt-14 max-w-2xl mx-auto">
          {/* Zone header — tells the sponsor what they're about to read
              so the bio block doesn't just appear as floating paragraphs. */}
          <div className="text-center mb-6 md:mb-8">
            <p className="text-xs font-bold uppercase tracking-[0.3em] text-[#D4A843] mb-2">
              About {firstName}
            </p>
            <div className="flex items-center justify-center gap-3 text-[#777]">
              {child.age && <span className="text-base">Age {child.age}</span>}
              {child.age && child.grade_class && <span className="text-[#ccc]" aria-hidden="true">&middot;</span>}
              {child.grade_class && (
                <span className="text-base">
                  {isGradeCode(child.grade_class)
                    ? gradeLabelForSponsor(child.grade_class as GradeCode)
                    : child.grade_class /* legacy fallback */}
                </span>
              )}
            </div>
          </div>

          {/* Pull quote from the child — in their own voice. The
              single strongest element on the page when it's present. */}
          {child.child_quote && (
            <div className="mb-8">
              <p
                className="text-2xl md:text-[1.65rem] text-[#0d0d0d] leading-snug"
                style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 500, fontStyle: 'italic' }}
              >
                &ldquo;{child.child_quote}&rdquo;
              </p>
              <p className="mt-3 text-xs uppercase tracking-[0.2em] text-[#aaa]">
                {firstName}
              </p>
            </div>
          )}

          {/* Structured fact lines. Each is its own tiny block so an
              empty field just disappears instead of leaving dead scaffold. */}
          {hasStructured && (
            <div className="mb-8 space-y-4">
              {child.home_village && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mb-1">
                    Home
                  </p>
                  <p className="text-[17px] md:text-lg text-[#444] leading-relaxed">{child.home_village}</p>
                </div>
              )}
              {child.family_context && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mb-1">
                    Family
                  </p>
                  <p className="text-[17px] md:text-lg text-[#444] leading-relaxed">{child.family_context}</p>
                </div>
              )}
              {child.loves && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mb-1">
                    About {firstName}
                  </p>
                  <p className="text-[17px] md:text-lg text-[#444] leading-relaxed">{child.loves}</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Below the hero: bio + sponsor CTA stacked in a single centered
            column. Originally a 2-col layout (bio left, CTA right) which
            looked unbalanced after the hero refactor — the CTA card hung
            off the right while everything else was centered. Now CTA
            sits directly under the bio, centered, full width of the
            reading column. */}
        <div className="max-w-2xl mx-auto mt-10 md:mt-12 space-y-8">
          {/* Bio + teacher + story placeholder */}
          <div>
            {/* Longer-form bio paragraph from the Notes field. */}
            {child.fun_fact && (
              <div className="mb-8">
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mb-2">
                  More about {firstName}
                </p>
                <div className="text-[17px] md:text-lg text-[#444] leading-relaxed [&_p+p]:mt-4 whitespace-pre-line">
                  {child.fun_fact}
                </div>
              </div>
            )}

            {/* Teacher quote — attributed, second human voice. */}
            {child.teacher_quote && (
              <div className="border-l-2 border-[#D4A843] pl-5 mb-8">
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mb-2">
                  From {firstName}&rsquo;s teacher
                </p>
                <p className="text-[17px] md:text-lg text-[#444] leading-relaxed italic">
                  &ldquo;{child.teacher_quote}&rdquo;
                </p>
                {child.teacher_name && (
                  <p className="mt-3 text-sm text-[#888]">{child.teacher_name}</p>
                )}
              </div>
            )}

            {/* "Story coming" placeholder — only when this kid has
                neither structured intake fields nor a Notes bio. */}
            {!hasStructured && !child.fun_fact && (
              <div className="bg-white border border-[#e8e0d4] p-5 mb-8">
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mb-2">
                  {firstName}&rsquo;s story
                </p>
                <p className="text-[#666] leading-relaxed">
                  We&rsquo;re gathering {firstName}&rsquo;s full profile
                  from the campus in Omoro District right now: home,
                  family, what they love, and a note from their teacher.
                  Sponsor them today and we&rsquo;ll send it to you as
                  soon as it&rsquo;s in our hands.
                </p>
              </div>
            )}
          </div>

          {/* ── Report cards + letters ───────────────────────────
              Sponsor / number-holder only. page.tsx already emptied
              these arrays for anyone else, so the presence check
              doubles as the entitlement check. Sits directly above
              the Penpal box: it's the same "documents from your kid"
              surface, and the upload email points here. */}
          <ChildDocuments
            firstName={firstName}
            reportCards={child.report_cards ?? []}
            letters={child.letters ?? []}
            photos={child.more_photos ?? []}
          />

          {/* ── Penpal box (INSIDE the ClaimGate reading column) ──
              Kevin's 2026-07-08 restructure: Penpal is the primary
              conversion surface and sits DIRECTLY under the child's
              bio, before any acknowledgment / $25-mo restated ask.
              Merged with the personal-photo-updates block via the
              `sponsorPortal` prop, so sponsors see thread + composer
              + campus updates as one continuous "your Naume inbox"
              surface, and non-sponsors see the frosted preview + the
              one CTA that covers the whole package.
              Departed kids skip the box entirely. */}
          {!child.departed_at && (
            <PenpalBox
              firstName={firstName}
              shirtNumber={Number(number)}
              thread={
                (child.viewer_is_sponsor || child.viewer_is_holder) &&
                noteThread.length > 0
                  ? noteThread
                  : undefined
              }
              // Correspondence flows to the REAL kid: on cycle pages
              // record_id is '' (synthesized identity) and the
              // composer/thread need the canonical row. The legacy id
              // stays the PAGE identity (HSP/BAN-0NN for cycle
              // numbers) — the notes API uses it to match the
              // holder's sponsorship row.
              childRecordId={child.correspondence_record_id}
              childIdLegacy={child.child_id ?? null}
              childId={child.child_id ?? null}
              childDisplayName={displayName}
              viewerState={
                child.viewer_is_sponsor
                  ? 'sponsor'
                  : child.viewer_is_holder
                    ? 'holder'
                    : child.viewer_signed_in
                      ? 'signed_in_visitor'
                      : 'anon'
              }
              holderCycleAvailable={holderCycleAvailable}
              group={dedication?.penpal}
              sponsorPortal={
                child.viewer_is_sponsor && portalData ? (
                  <SponsorPortalSections
                    firstName={firstName}
                    latestChildUpdate={portalData.latestChildUpdate}
                  />
                ) : null
              }
            />
          )}

          {/* RIGHT — CTA card. State-aware per viewer identity. The
              departed-kid branch (auto-reveal model, §0b): a
              sponsor/holder sees a quiet &ldquo;your new kid is on the
              way&rdquo; card that points them at /me for their other
              relationships; a cold visitor sees the brand mechanic
              (Shirt → Number → Kid) as the path to meeting a kid
              of their own. No &ldquo;Hope Bridge&rdquo; (off-brand) and no
              link to / for browsing — humans don&rsquo;t pick the kid,
              the Number does. */}
          <div>
            {child.departed_at ? (
              (child.viewer_is_sponsor || child.viewer_is_holder) ? (
                <div className="bg-white border-2 border-[#D4A843]/30 p-7">
                  <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-3">
                    Number being reassigned
                  </p>
                  <p
                    className="text-xl md:text-2xl text-[#0d0d0d] mb-3 leading-tight"
                    style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
                  >
                    Your new kid is on the way.
                  </p>
                  <p className="text-[#555] leading-relaxed mb-5">
                    {firstName} has moved on, and #{number} is being
                    connected to a new kid at the campus. We&rsquo;ll
                    email you the moment they&rsquo;re ready to meet.
                  </p>
                  <p className="text-xs text-[#888] leading-relaxed">
                    See your other kids and updates from{' '}
                    <Link href="/me" className="text-[#D4A843] hover:underline font-bold">
                      Your kids
                    </Link>{' '}
                    in the nav.
                  </p>
                </div>
              ) : (
                <div className="bg-white border border-[#e8e0d4] p-7 text-center">
                  <p
                    className="text-xl text-[#0d0d0d] mb-3"
                    style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
                  >
                    {firstName} is no longer at the campus.
                  </p>
                  <p className="text-[#555] leading-relaxed mb-5">
                    Their record stays here because their story
                    matters. Want a kid of your own? Every Be A Number
                    Shirt comes with a Number on the back, and that
                    Number is a real kid at the campus.
                  </p>
                  <Link
                    href="/shirts"
                    className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-10 hover:bg-[#c49a3a] transition-colors"
                  >
                    Get a Shirt
                  </Link>
                </div>
              )
            ) : child.viewer_is_sponsor || child.viewer_is_holder ? (
              /* Signed-in states get NOTHING at this position anymore —
                 the slim viewer-state strip (under the photo and name since 2026-12-23) moved up
                 on 2026-07-08 per Kevin. Sponsor + holder acknowledgment
                 lives up there so viewers know their state before
                 meeting the kid, not after. */
              null
            ) : (
              /* Cold-visitor pitch removed 2026-07-08 (Kevin round 2).
                 The "Want {firstName} to be yours?" card lived here
                 and duplicated the exact ask PenpalBox now makes:
                 both showed the value prop, both offered a Sponsor
                 CTA. The PenpalBox anon variant carries both entry
                 points now — sign-in for existing sponsors and
                 sponsor-for-$25/mo for new visitors — so this
                 additional card was pure redundancy.

                 Preserving null here (not an empty fragment) so the
                 layout collapses cleanly and the AwardsTimeline /
                 SotmTimeline sections below sit closer to the bio.
                 If we ever want a cold-visitor pitch back, it belongs
                 as a variant INSIDE PenpalBox, not as a separate
                 card that competes for the same click. */
              null
            )}
          </div>
        </div>
        </ClaimGate>

        {/* ── Post-reveal claim prompt ─────────────────────────────
            Speaks to the person the product is built around: someone
            holding a NEW shirt, post-reveal, at their emotional peak,
            who isn't signed in yet. The strip above the hero and the
            PenpalBox both lead with "Sign in to sponsor"; this card
            makes the smallest possible ask on its own beat — claim
            the number, free, no password — timed to the reveal
            ('ban-reveal-done' + ~5s of stillness), dismissible
            per-kid via localStorage. Gated OFF for anyone signed in
            (sponsor, holder, or signed in for a different kid) and
            for Shirt + Stay cookie-holders, who get the stronger
            ClaimMatchCard at the top instead. Departed kids skip it —
            memorial pages make no asks. */}
        {!child.departed_at &&
          !child.viewer_signed_in &&
          !child.viewer_is_sponsor &&
          !child.viewer_is_holder &&
          !showClaimCard && (
            /* max-w-2xl matches the reading column above (bio +
               PenpalBox live in a max-w-2xl column inside the
               max-w-5xl main). Without the constraint this card
               rendered edge-to-edge of the 5xl main and read as a
               full-width slab under the narrower penpal card. */
            <div className="mt-12 md:mt-16 max-w-2xl mx-auto">
              <ClaimThisNumberCard
                shirtNumber={Number(number)}
                firstName={firstName}
                viewerLooksLikeBuyer={viewerLooksLikeBuyer}
              />
            </div>
          )}

        {/* NOTE: the "Updates straight from {firstName}" section used
            to render here as its own block. Merged into PenpalBox via
            the `sponsorPortal` prop on 2026-07-08 — personal updates
            are part of the penpal package, not a separate surface. */}

        {/* ── Awards timeline ──
            Every Student of the Month award the kid has earned,
            newest first. The retention accumulator — a kid picked
            three times over two years reads as a real person with
            a growing story, not a static profile. Sponsor + holder
            only; silent for cold visitors and when there's no
            history yet. */}
        {!child.departed_at &&
          (child.viewer_is_sponsor || child.viewer_is_holder) &&
          sotmAwards.length > 0 && (
            <div className="mt-12 md:mt-16">
              <AwardsTimeline firstName={firstName} awards={sotmAwards} />
            </div>
          )}

        {/* PenpalBox now lives inside the ClaimGate reading column
            above (right under the bio, before the acknowledgment
            box), matching Kevin's 2026-07-08 flow restructure. */}

        {/* The "Take {firstName} with you" share block rendered here
            until 2026-07-08 (Kevin: "hide this part for now... i dont
            love it"). ShareKidCard was deleted 2026-10-28; git history
            has it if it comes back with a stronger reason to share. */}

        {/* ── Relationship card + public campus newsfeed ──────────
            The card frames the read for signed-in viewers: sponsors
            get the quiet "you're already in this with {firstName}"
            acknowledgment (no CTA); signed-in non-sponsors — holders
            and sponsors of other kids — get the page's direct $25/mo
            ask with the Stripe button. Anon visitors skip the card
            entirely: sponsorship is session-gated (non-negotiable #4)
            and their path runs sign-in-first through the PenpalBox
            and claim card. Departed kids skip both — memorial pages
            make no asks. */}
        {!child.departed_at &&
          child.viewer_signed_in &&
          child.correspondence_record_id &&
          child.child_id && (
            <div className="mt-12 md:mt-16">
              <RelationshipCard
                firstName={firstName}
                shirtNumber={Number(number)}
                viewerIsSponsor={!!child.viewer_is_sponsor}
                childRecordId={child.correspondence_record_id}
                childId={child.child_id}
                displayName={displayName}
                existingCustomerId={buyerHint?.customerId ?? undefined}
                buyerEmail={buyerHint?.email ?? undefined}
                viewerLooksLikeBuyer={viewerLooksLikeBuyer}
              />
            </div>
          )}
        {/* ── Christmas card box ──
            Seasonal. The Christmas card box for the number's holder or
            sponsors (the $30 present ask is under the photo and name). Shown while the
            campaign is open (src/lib/christmas.ts); memorial pages skip it;
            renders nothing for viewers with no card to write. */}
        {!child.departed_at && christmasIsOpen() && christmasCardState !== 'none' && (
          <div className="mt-12 md:mt-16 max-w-2xl mx-auto">
            <ChristmasGiftCard
              part="card"
              shirtNumber={Number(number)}
              firstName={firstName}
              year={CHRISTMAS.year}
              amounts={CHRISTMAS.amounts}
              perKidCost={CHRISTMAS.perKidCost}
              customMin={CHRISTMAS.customMin}
              customMax={CHRISTMAS.customMax}
              closesOnLabel={christmasClosesLabel()}
              designation={CHRISTMAS.designation}
              cardState={christmasCardState}
              childRecordId={child.correspondence_record_id}
              childIdLegacy={child.child_id ?? null}
            />
          </div>
        )}
        {!child.departed_at && recentNewsletters.length > 0 && (
          <div className="mt-12 md:mt-16">
            <CampusNewsfeed
              firstName={firstName}
              newsletters={recentNewsletters}
            />
          </div>
        )}

        {/* ── Other kids at the campus ──
            Pool model rendered as a feature. Below the newsfeed for
            every kid page. Surfaces well-profiled, well-loved kids
            so the visitor sees the campus as populated, not a single
            file. Departed kids skip this too — their page is about
            them, not a directory. */}
        {!child.departed_at && (
          <OtherKidsAtCampus
            // Canonical id so the kid behind a cycle number excludes
            // THEMSELF from their own "other kids" carousel.
            currentRecordId={child.correspondence_record_id}
            currentShirtNumber={Number(number)}
            currentFirstName={firstName}
          />
        )}

        {/* ── Reorder another shirt with #N ───────────────────────
            2026-07-10 mechanic (Kevin): a sponsor OR unconverted
            shirt-holder can order another shirt with the SAME
            Number pressed on it. Different color, an extra, a spare
            — same kid, same Number, NOT a new sponsorship and NOT a
            new child pairing. Positioned AFTER OtherKidsAtCampus per
            Kevin's 2026-07-10 request — the "meet someone else"
            block is the campus-wide beat; the reorder card is
            personal-relationship-specific and reads better below.
            Departed kids skip: the relationship has a different
            frame there. */}
        {/* Sponsors only (2026-08-02, Kevin): for an unconverted
            holder, the ONLY purchase button on their kid's page was
            "order another shirt" while sponsorship had no presence —
            exactly backwards. Holders now get the sponsor ask (the
            RelationshipCard above + PenpalBox upsell); the shirt
            reorder is a perk that appears once they're monthly. */}
        {!child.departed_at &&
          child.viewer_is_sponsor &&
          viewerCanReorder &&
          child.sponsor_code && (
            <ReorderShirtCard
              firstName={firstName}
              shirtNumber={Number(number)}
              sponsorCode={child.sponsor_code}
              returnTo={`/children/${number}`}
              justOrdered={justReordered}
            />
          )}

        {/* ── Kids you've met ──
            Client-side localStorage history. Renders nothing until
            the visitor has met at least 2 kids. Excludes the current
            one. Builds a sense of accumulating relationships across
            the campus. */}
        <RecentKidsStrip excludeShirtNumber={Number(number)} />

        {/* Track this visit in the client's local history. Renders
            nothing — pure mount side-effect. */}
        <RecentKidsTracker
          shirtNumber={Number(number)}
          displayName={displayName}
          firstName={firstName}
          photoUrl={child.photo_url}
        />

        {/* Mark this kid's updates as seen for the current browser —
            but ONLY when the viewer actually has a relationship with
            this kid (sponsor OR holder). Both see sponsor-gated content;
            both should clear the pill by visiting.
            An anonymous visit to /children/17 (someone typing numbers
            into the site) shouldn't stamp localStorage "seen up to now"
            because they never got to see the sponsor-only updates.
            If they later became the sponsor of #17, we'd wrongly
            suppress the NEW pill for updates that pre-date their real
            sign-in. */}
        {(child.viewer_is_sponsor || child.viewer_is_holder) && (
          <MarkKidUpdatesSeen
            childIdLegacy={child.child_id ?? null}
          />
        )}

        </RevealOverlay>
        </ReassignReveal>
      </main>

      <BANFooter />
    </div>
  );
}
