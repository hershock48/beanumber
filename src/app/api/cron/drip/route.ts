/**
 * Drip Nurture Cron Job
 *
 * GET /api/cron/drip
 *
 * Runs daily. Finds Donors with DripNextSend <= today and sends the next
 * email in their assigned pipeline. Currently supports:
 *
 *   - shirt_nurture: 4 follow-up emails (emails 2–5) over ~30 days for
 *     shirt-only buyers, nudging them toward monthly sponsorship.
 *
 * Enrollment happens in the Stripe webhook (shirt-only branch). The webhook
 * sets DripPipeline, DripStage=0, DripNextSend, DripChildName, DripShirtNumber.
 * This cron picks it up from there.
 *
 * When a buyer converts to a monthly sponsor (subscription created), the
 * webhook clears the drip fields so they stop receiving nurture emails.
 *
 * Secured by CRON_SECRET (same as other cron endpoints).
 */

import { NextRequest, NextResponse } from 'next/server';
import { and, asc, eq, gte, isNotNull, lte, sql } from 'drizzle-orm';
import { sendEmail, stripHtml } from '@/lib/email';
import { db } from '@/lib/db/client';
import { donors as donorsTable, fulfillments } from '@/lib/db/schema';
import { getEmailConfig } from '@/lib/env';
import { TEES_VIA_PRINTFUL } from '@/lib/products';
import { isWorn, numberPlace, pieceName } from '@/lib/printful/shipped-email';
import { notesSayReorder } from '@/lib/printful/orders-copy';
import { dripPiece, swapPieceWords } from '@/lib/drip-pieces';
import { heyName } from '@/lib/greeting-name';
import { buildUnsubscribeUrl } from '@/lib/unsubscribe-token';
import { emailsThatUnsubscribed } from '@/lib/unsubscribes';
import { UNSUBSCRIBE_SLOT, afterSend, splitUnsubscribed, unsubscribeHeaders, withUnsubscribeLink } from '@/lib/drip-unsubscribe';
import { getDripFacts } from '@/lib/drip-facts';
import { dripLogType, fitsToday, type DripFacts } from '@/lib/drip-rules';
import { mirrorCommunication } from '@/lib/db/webhook-bridge';

// ── Constants ────────────────────────────────────────────────────────────────

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org';

// ── Auth ─────────────────────────────────────────────────────────────────────

function validateCronAuth(request: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return process.env.NODE_ENV !== 'production';

  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) return authHeader.slice(7) === cronSecret;

  const { searchParams } = new URL(request.url);
  return searchParams.get('secret') === cronSecret;
}

// ── Pipeline configurations ──────────────────────────────────────────────────
//
// shirt_nurture (4 emails, ~34 days):
//   Stage 0 → Day 10: "Did it arrive?" (by now they should have it)
//   Stage 1 → Day 16: "Enter your number"
//   Stage 2 → Day 24: "Here's what happened" + conversion ask
//   Stage 3 → Day 34: "Last one from me" + final nudge
//
// sponsor_onboard (3 emails, ~21 days):
//   Stage 0 → Day 3:  "Here's your portal" — login + meet your child
//   Stage 1 → Day 10: "Your first update is coming" — set expectations
//   Stage 2 → Day 21: "You've been here a month" — celebrate, impact
//
// donor_convert (3 emails, ~25 days):
//   Stage 0 → Day 5:  "Here's what your donation did" — specific impact
//   Stage 1 → Day 14: "Meet the kids" — introduce sponsorship model
//   Stage 2 → Day 25: "Last one from me" — final respectful nudge
//
// shirt_sponsor (4 emails, ~32 days):
//   Stage 0 → Day 10: "Did it arrive?" — arrival check + teases reveal
//   Stage 1 → Day 15: "Meet your child" — how to enter the number on the site
//   Stage 2 → Day 22: "What your first month did" — impact, updates coming
//   Stage 3 → Day 32: "Thank you for staying" — celebrate, tell one friend
//
// monthly_donor (3 emails, ~22 days):
//   Stage 0 → Day 3:  "Thank you for going monthly" — impact, what $X/mo does
//   Stage 1 → Day 12: "Inside the campus" — how it works, meet the kids
//   Stage 2 → Day 22: "Something I want to show you" — gentle intro to sponsorship

type PipelineConfig = { gaps: number[]; maxStages: number };

const PIPELINE_CONFIGS: Record<string, PipelineConfig> = {
  shirt_nurture:    { gaps: [6, 6, 8, 10], maxStages: 4 },
  // In-person variant: same 4-email cadence as shirt_nurture but the
  // day-0 email body is rewritten to "your shirt is in your hands"
  // instead of "your shirt's in the mail" since the buyer walked away
  // with the shirt at a farmers market booth. Branch lives in
  // shirtNurtureEmail(stage=0) on donor.pipeline === this value.
  shirt_nurture_inperson: { gaps: [6, 6, 8, 10], maxStages: 4 },
  sponsor_onboard:  { gaps: [3, 7, 11],    maxStages: 3 },
  donor_convert:    { gaps: [5, 9, 11],    maxStages: 3 },
  shirt_sponsor:    { gaps: [3, 5, 7, 10], maxStages: 4 },
  monthly_donor:    { gaps: [3, 9, 10],    maxStages: 3 },
};

type DripDonor = {
  donorId: string;         // Postgres UUID
  email: string;
  firstName: string;
  pipeline: string;
  dripStage: number;
  childName: string;       // may be comma-separated for multi-shirt orders
  shirtNumber: string;     // may be comma-separated for multi-shirt orders
  marketLocation: string;  // e.g. 'Marshall' for farmers-market buyers; '' otherwise
  printful?: boolean;      // bought a Printful piece recently (set in the send loop)
  // The Printful piece the emails talk about (set in the send loop): the
  // words "shirt" and "on the back" are swapped for it (drip-pieces.ts).
  piece?: { piece: string; where: string; worn: boolean } | null;
};

// Helpers for multi-shirt handling
// Each number once: a sticker bought with a shirt carries the shirt's
// number (src/lib/shared-numbers.ts), and that is one kid, not two.
function parseShirtNumbers(raw: string): number[] {
  return Array.from(new Set(String(raw).split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n))));
}
function parseChildNames(raw: string): string[] {
  return String(raw).split(',').map(s => s.trim()).filter(Boolean);
}

// ── Email templates ──────────────────────────────────────────────────────────

// Shared email wrapper
function wrapEmail(body: string) {
  return `<!DOCTYPE html>
<html>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
  <body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">
    ${body}
    <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">
    <p style="font-size: 12px; color: #999; line-height: 1.5;">
      Be A Number, International<br>
      <a href="${SITE_URL}" style="color: #D4A843;">beanumber.org</a> &nbsp;&middot;&nbsp;
      <a href="mailto:Kevin@beanumber.org" style="color: #D4A843;">Kevin@beanumber.org</a>${UNSUBSCRIBE_SLOT}
    </p>
  </body>
</html>`;
}

function shirtNurtureEmail(
  stage: number,
  donor: DripDonor
): { subject: string; html: string } | null {
  const { firstName, shirtNumber } = donor;
  // Stockpile model: never name a specific child or quote a specific
  // shirt number in any of these emails. The buyer-to-child match
  // happens when the buyer reads the number off the back of their
  // shirt and visits beanumber.org/[number] — we don't pre-assign at
  // checkout anymore, so we don't write the match as if we know it.
  // `multi` is still useful for grammar ("your shirts" vs "your shirt"),
  // since the buyer literally has more than one physical shirt — but
  // we don't list the numbers.
  const numbers = parseShirtNumbers(shirtNumber);
  const multi = numbers.length > 1;
  // Route the &ldquo;sponsor for $25/mo&rdquo; CTAs toward the user&rsquo;s OWN
  // kid page when we have a single Number to point at. The recipient
  // already owns a Shirt; sending them to /shirts says &ldquo;buy another
  // Shirt&rdquo;, which is the wrong nudge for a campaign whose whole
  // theme is &ldquo;sponsor the kid behind the Shirt you have.&rdquo; Multi-
  // shirt buyers fall back to the homepage Number ritual since we
  // can&rsquo;t pick &ldquo;the&rdquo; kid for them.
  const sponsorUrl = !multi && numbers[0]
    ? `${SITE_URL}/children/${numbers[0]}`
    : `${SITE_URL}/`;

  switch (stage) {
    // ── Email 1: Your kid is waiting (ship + 3 days) ──────────────────────
    // Jobs-filter rewrite per docs/claude/mystery_copy.md §0. The brand
    // tagline ("The number is how you meet them. $25 a month is how you stay.")
    // rides above the body as the architectural truth; the body itself names
    // the IVE (a real kid in a real classroom right now) and the three-action
    // close (open / find / meet). P.S. seeds the unboxing photo behavior and
    // puts Simon's name on the campus side of the relationship.
    case 0: {
      // Branch on pipeline name so in-person market buyers (who have the
      // shirt in hand from a booth) don't get a "your shirt's in the mail"
      // email. Same brand voice, same action sequence (find number → look
      // it up → meet the kid), different opener.
      const isInPerson = donor.pipeline === 'shirt_nurture_inperson';

      let bodyParagraph: string;
      let postscript: string;

      if (isInPerson) {
        // If we tagged the booth with a market location (e.g. 'Marshall'),
        // use it as a recognition cue in the opener. Cash buyers at a small-
        // town farmers market are the warmest leads in the file — they
        // handed cash to a stranger because of a face-to-face conversation.
        // Naming the place reactivates that memory and roughly doubles
        // open-to-claim conversion versus a generic in-person opener.
        const loc = donor.marketLocation; // 'Marshall' | '' | etc.
        const boothRef = loc ? `at the ${loc} booth on Saturday` : `at the booth`;
        const recapPrefix = loc ? `Thanks for stopping by ${boothRef}` : `Thanks for stopping by the booth`;

        bodyParagraph = multi
          ? `<p>${recapPrefix}, you walked away with ${numbers.length} shirts. A real kid is on the other side of each number printed on them. Neither of us knows who yet. Flip the shirts over, find the numbers, and meet them at <a href="${SITE_URL}" style="color: #D4A843; font-weight: bold;">beanumber.org</a>.</p>`
          : `<p>${recapPrefix}, you walked away with your shirt. A real kid is on the other side of the number printed on it. Neither of us knows who yet. Flip the shirt over, find the number, and meet them at <a href="${SITE_URL}" style="color: #D4A843; font-weight: bold;">beanumber.org</a>.</p>`;
        // No "P.S. take a picture when you open it" — they already opened
        // it at the booth. The breadcrumb back to Simon's side.
        postscript = `<p style="color: #777; font-size: 14px; margin-top: 24px;">P.S. If you took a photo at the booth, send it back. We share those with the team at the campus so the kids see who&rsquo;s wearing their number.</p>`;
      } else {
        bodyParagraph = multi
          ? `<p>Your shirts are in the mail. A real kid is on the other side of each number printed on them. Neither of us knows who yet. Open the bag, find the numbers, and meet them at <a href="${SITE_URL}" style="color: #D4A843; font-weight: bold;">beanumber.org</a>.</p>`
          : `<p>Your shirt&rsquo;s in the mail. A real kid is on the other side of the number printed on it. Neither of us knows who yet. Open the bag, find the number, and meet them at <a href="${SITE_URL}" style="color: #D4A843; font-weight: bold;">beanumber.org</a>.</p>`;
        postscript = `<p style="color: #777; font-size: 14px; margin-top: 24px;">P.S. When you open it, take a picture. We send those to the team at the campus, and the kids see who&rsquo;s wearing their number.</p>`;
      }

      return {
        subject: "Your kid is waiting.",
        html: wrapEmail(`
          <p style="margin-top: 0; font-style: italic; color: #0d0d0d; font-size: 17px; text-align: center; line-height: 1.5;">The number is how you meet them.<br>$25 a month is how you stay.</p>
          <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 24px 0;">
          <p>Hey ${firstName},</p>
          ${bodyParagraph}
          <p style="text-align: center; margin: 28px 0;">
            <a href="${SITE_URL}" style="display: inline-block; background: #D4A843; color: #0d0d0d; font-weight: bold; text-decoration: none; padding: 14px 32px; font-size: 15px; letter-spacing: 0.05em;">ENTER YOUR ${multi ? 'NUMBERS' : 'NUMBER'}</a>
          </p>
          <p>Kevin</p>
          ${postscript}
        `),
      };
    }

    // ── Email 2: A real campus moment (ship + 9 days) ─────────────────────
    case 1:
      return {
        subject: "Something I want to tell you about",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>We have 65 kids enrolled at our school in Northern Uganda right now, from Nursery up through Primary Five. ${multi ? `The kids your shirts are connected to are` : `The kid your shirt is connected to is`} in there.</p>
          <p>In Teacher Susan&rsquo;s class this past term, every kid in the room started the year unable to write. By the time the term closed, every one of them was writing on their own. That happened because three things stayed in place: fed kids walking in every morning, a teacher who knew her stuff at the front of the room, and chalk and notebooks that didn&rsquo;t run out before the term ended.</p>
          <p>The chalk doesn&rsquo;t show up by itself. Shirt buyers and sponsors here keep it stocked.</p>
          <p>If you haven&rsquo;t yet, this is a good moment to flip ${multi ? `your shirts` : `your shirt`} over, read the ${multi ? `numbers` : `number`} off the back, and go meet ${multi ? `the kids` : `the kid`} at <a href="${SITE_URL}" style="color: #D4A843; font-weight: bold;">beanumber.org</a>.</p>
          <p style="text-align: center; margin: 24px 0;">
            <a href="${SITE_URL}" style="display: inline-block; background: #D4A843; color: #0d0d0d; font-weight: bold; text-decoration: none; padding: 14px 32px; font-size: 15px; letter-spacing: 0.05em;">ENTER YOUR ${multi ? 'NUMBERS' : 'NUMBER'}</a>
          </p>
          <p>Kevin</p>
        `),
      };

    // ── Email 3: Conversion ask, tied to the claim (ship + 17 days) ───────
    case 2:
      return {
        subject: multi ? "About the kids behind your shirts" : "About the kid behind your shirt",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          ${multi
            ? `<p>If you&rsquo;ve claimed your numbers by now, you&rsquo;ve seen the kids&rsquo; pages. You know their names, their grades, and what makes each one of them themselves. They&rsquo;re real people.</p>
               <p>Owning the numbers connects you to them. Sponsoring at $25 a month per kid turns that into school fees, two meals a day, and medical care at the campus. The sponsor gets letters, photos, and report cards. The kid knows their sponsor&rsquo;s name.</p>`
            : `<p>If you&rsquo;ve claimed your number by now, you&rsquo;ve seen your kid&rsquo;s page. You know their name, their grade, their family, and what they said when their teacher asked what they want to do. They&rsquo;re a real person.</p>
               <p>Owning the number connects you to them. Sponsoring at $25 a month turns that into school fees, two meals a day, and medical care at the campus. The sponsor gets letters, photos, and report cards. The kid knows their sponsor&rsquo;s name.</p>`
          }
          <p>This is the part where the relationship goes from a number on a shirt to ${multi ? `kids` : `a kid`} you actually know.</p>
          <p style="text-align: center; margin: 24px 0;">
            <a href="${sponsorUrl}" style="display: inline-block; background: #D4A843; color: #0d0d0d; font-weight: bold; text-decoration: none; padding: 14px 32px; font-size: 15px; letter-spacing: 0.05em;">SPONSOR FOR $25/MO</a>
          </p>
          <p>Kevin</p>
        `),
      };

    // ── Email 4: Warm close — door stays open (ship + 27 days) ────────────
    case 3:
      return {
        subject: "I'll stop showing up after this one",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>I&rsquo;ll stop showing up in your inbox after this one.</p>
          <p>The shirt is how you found us. The number is how you met ${multi ? `your kids` : `your kid`}. Sponsorship, if you go that route, is how you stay in their life: you get a penpal, monthly photos, report cards, and campus updates. $25/month, cancel anytime, and you&rsquo;d be welcome.</p>
          <p style="text-align: center; margin: 24px 0;">
            <a href="${sponsorUrl}" style="display: inline-block; background: #D4A843; color: #0d0d0d; font-weight: bold; text-decoration: none; padding: 14px 32px; font-size: 15px; letter-spacing: 0.05em;">START A SPONSORSHIP</a>
          </p>
          <p>From here on out, when you hear from me it&rsquo;ll be the monthly newsletter from the campus. Once you&rsquo;ve claimed ${multi ? `your numbers` : `your number`}, those updates have ${multi ? `your kids` : `your kid`} in them specifically. No more nudges.</p>
          <p>Wear ${multi ? `the shirts` : `the shirt`} with pride.</p>
          <p>Kevin</p>
        `),
      };

    default:
      return null;
  }
}

// ── Sponsor onboard emails ──────────────────────────────────────────────────

function sponsorOnboardEmail(
  stage: number,
  donor: DripDonor
): { subject: string; html: string } | null {
  const { firstName, childName, shirtNumber } = donor;
  const numbers = parseShirtNumbers(shirtNumber);
  const names = parseChildNames(childName);
  const firstNumber = numbers[0];
  const firstName_ = names[0] || '';
  const childUrl = firstNumber ? `${SITE_URL}/children/${firstNumber}` : SITE_URL;
  const childUrlLabel = firstNumber ? `beanumber.org/${firstNumber}` : 'beanumber.org';
  const displayChildName = firstName_ || childName;

  switch (stage) {
    case 0:
      return {
        subject: "Your sponsorship is active",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>Your sponsorship is active, and I wanted to make sure you have everything you need to get started.</p>
          ${displayChildName
            ? `<p><strong>Here&rsquo;s what you unlocked:</strong> you get a penpal, monthly photos, report cards, and campus updates. $25/month. ${displayChildName} is your penpal.</p><p>Your $25 a month supports school fees, two meals a day, and medical care at the campus where ${displayChildName} goes to school. For a lot of the kids on campus, those meals are the only ones they get all day, so this matters starting right now.</p>`
            : `<p><strong>Here&rsquo;s what you unlocked:</strong> you get a penpal, monthly photos, report cards, and campus updates. $25/month.</p><p>Your $25 a month supports school fees, two meals a day, and medical care at the campus where your kid goes to school. For a lot of the kids on campus, those meals are the only ones they get all day, so this matters starting right now.</p>`
          }
          ${firstNumber
            ? `<p><strong>${displayChildName ? `${displayChildName}’s` : 'Your'} page is at <a href="${childUrl}" style="color: #D4A843; font-weight: bold;">${childUrlLabel}</a>.</strong> Bookmark it. That&rsquo;s where penpal letters, photos, and campus updates show up. Your browser remembers you after your first visit, so there&rsquo;s no separate login to keep track of.</p>`
            : `<p><strong>Penpal letters, photos, and campus updates show up on your kid&rsquo;s page at <a href="${SITE_URL}" style="color: #D4A843; font-weight: bold;">beanumber.org</a>.</strong></p>`
          }
          <p>If you ever want to write to ${displayChildName || 'your kid'}, reply to this email. The team on the ground handles delivery and translation. And if you ever can&rsquo;t get back to your page, write me at <a href="mailto:Kevin@beanumber.org" style="color: #D4A843; font-weight: bold;">Kevin@beanumber.org</a> and I&rsquo;ll sort it out.</p>
          <p>Kevin</p>
        `),
      };

    case 1:
      return {
        subject: "What to expect over the next few weeks",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>Here&rsquo;s what to expect over the next few weeks.</p>
          <p>The team on the ground in Uganda posts updates from the campus as things happen. ${displayChildName ? `You&rsquo;ll hear about ${displayChildName} specifically` : 'You&rsquo;ll hear about your child specifically'}: what they&rsquo;re studying, how they&rsquo;re doing in class, sometimes a photo or a penpal letter. Those updates show up on ${displayChildName ? `${displayChildName}&rsquo;s page` : 'your kid&rsquo;s page'} at <a href="${childUrl}" style="color: #D4A843; font-weight: bold;">${childUrlLabel}</a> and by email.</p>
          <p>If you want to write to ${displayChildName || 'your child'}, open ${displayChildName ? `${displayChildName}&rsquo;s page` : 'their page'} and use the Penpal composer. The team reads every note, translates when needed, and hands it over in person.</p>
          <p>Kevin</p>
        `),
      };

    case 2:
      return {
        subject: "Checking in after your first month",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>You&rsquo;ve been sponsoring for about a month now, so here&rsquo;s what your $25 supported this month: ${displayChildName ? `${displayChildName} went` : 'your child went'} to school every day, ate breakfast and lunch at the campus every day, and had a nurse available whenever they needed one. Same thing will happen next month because you&rsquo;re still here.</p>
          <p>One thing that really helps us grow: if you know someone who&rsquo;d be into what we do, send them a quick text. It doesn&rsquo;t need to be a whole thing, something like &ldquo;I sponsor a kid in Uganda through this org called Be A Number, you should check it out.&rdquo; That&rsquo;s genuinely how most of our sponsors find us.</p>
          <p>${displayChildName ? `${displayChildName}&rsquo;s page` : 'Your kid&rsquo;s page'} at <a href="${childUrl}" style="color: #D4A843; font-weight: bold;">${childUrlLabel}</a> has the latest updates whenever you want to check in.</p>
          <p>Kevin</p>
        `),
      };

    default:
      return null;
  }
}

// ── Donor conversion emails ─────────────────────────────────────────────────

function donorConvertEmail(
  stage: number,
  donor: DripDonor
): { subject: string; html: string } | null {
  const { firstName } = donor;

  switch (stage) {
    case 0:
      return {
        subject: "Following up on your donation",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>I wanted to follow up and let you know where your donation actually went, because I think that matters.</p>
          <p>It went to the campus in Northern Uganda. One campus, one team on the ground. The budget supports school fees, meals, and medical care for the children there, and you can know any of them by name. We&rsquo;re small on purpose, which means I can tell you exactly where your money ends up.</p>
          <p>Thank you for trusting us with it.</p>
          <p>Kevin</p>
        `),
      };

    case 1:
      return {
        subject: "A little more about how we work",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>I wanted to tell you a little more about how we work, since you already took a chance on us once.</p>
          <p>Every child at our campus has a number, and that number is the bridge to a sponsor. The sponsor pays $25 a month, which supports school, two meals a day, and medical care at the campus. In return, the sponsor gets letters, photos, and report cards from the specific kid whose number they carry. The kid knows their sponsor&rsquo;s name. It&rsquo;s a real relationship between two real people, and that&rsquo;s kind of the whole point of what we built.</p>
          <p>If you want in, grab a shirt and the number on the back is your kid. <a href="${SITE_URL}/shirts" style="color: #D4A843; font-weight: bold;">Pick a shirt here</a>.</p>
          <p style="text-align: center; margin: 24px 0;">
            <a href="${SITE_URL}/shirts" style="display: inline-block; background: #D4A843; color: #0d0d0d; font-weight: bold; text-decoration: none; padding: 14px 32px; font-size: 15px; letter-spacing: 0.05em;">GET A SHIRT</a>
          </p>
          <p>Kevin</p>
        `),
      };

    case 2:
      return {
        subject: "I'll stop showing up after this one",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>I&rsquo;ll stop showing up in your inbox after this one.</p>
          <p>What you gave went to real kids. It supported meals, kept them in school, and kept the nurse on campus on the days they needed one. That&rsquo;s where it landed, with no admin layer between your gift and the kids who got fed.</p>
          <p>If you ever want to go deeper, sponsoring a child for $25 a month connects you to one specific kid at the campus by name. You get letters, photos, and report cards from them. Or grab a shirt at <a href="${SITE_URL}/shirts" style="color: #D4A843; font-weight: bold;">beanumber.org/shirts</a> and the number on the back is your kid.</p>
          <p style="text-align: center; margin: 24px 0;">
            <a href="${SITE_URL}/shirts" style="display: inline-block; background: #D4A843; color: #0d0d0d; font-weight: bold; text-decoration: none; padding: 14px 32px; font-size: 15px; letter-spacing: 0.05em;">GET A SHIRT</a>
          </p>
          <p>From here on out, when you hear from me it&rsquo;ll be the monthly newsletter from the campus. Thank you again.</p>
          <p>Kevin</p>
        `),
      };

    default:
      return null;
  }
}

// ── Shirt + sponsor combo emails ────────────────────────────────────────────

// Printful pieces have the number printed; Kevin's in-house tees have it
// pressed. Every tee goes to Printful once TEES_VIA_PRINTFUL is on.
const putOn = (donor: DripDonor) => (donor.printful || TEES_VIA_PRINTFUL ? 'printed' : 'pressed');

function shirtSponsorEmail(
  stage: number,
  donor: DripDonor
): { subject: string; html: string } | null {
  const { firstName, shirtNumber } = donor;
  const numbers = parseShirtNumbers(shirtNumber);
  const multi = numbers.length > 1;
  const PUT_ON = putOn(donor);

  switch (stage) {
    case 0:
      return {
        subject: multi ? "Your shirts are on their way" : "Your shirt is on its way",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          ${multi
            ? `<p>Your ${numbers.length} shirts shipped, so they should be with you any day now if they aren&rsquo;t already.</p>
               <p>When they arrive, check the back of each one. Every shirt has a different number ${PUT_ON} below the main design, and every number belongs to a real child at our campus in Northern Uganda. You&rsquo;ll come back to the site, enter each number, and meet them.</p>`
            : `<p>Your shirt shipped, so it should be with you any day now if it isn&rsquo;t already.</p>
               <p>When it arrives, check the back of the shirt. There&rsquo;s a number ${PUT_ON} below the main design, and that number belongs to a real child at our campus in Northern Uganda. You&rsquo;ll come back to the site, enter the number, and meet them.</p>`
          }
          <p>You also signed up for monthly sponsorship, which means your $25 a month is already at work. It supports school fees, two meals a day, and medical care at the campus, and that started the day you signed up. You&rsquo;re a sponsor right now, even before the ${multi ? 'shirts arrive' : 'shirt arrives'}.</p>
          <p>Once you&rsquo;ve gotten your ${multi ? 'shirts' : 'shirt'} and entered the number on the site, your sponsor view unlocks right on that page: updates, photos, the whole thing. I want you to have the ${multi ? 'shirts' : 'shirt'} in hand first.</p>
          <p>Kevin</p>
        `),
      };

    case 1: {
      return {
        subject: multi ? "Have you met your kids yet?" : "Have you met your child yet?",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          ${multi
            ? `<p>Your shirts should be there by now. Each one has a different number ${PUT_ON} on the back, and each number belongs to a real child at the campus. Enter each number at <a href="${SITE_URL}" style="color: #D4A843; font-weight: bold;">beanumber.org</a> to meet the kid behind it.</p>
               <p>Your sponsorship is already supporting school fees, meals, and medical care for the children at the campus.</p>`
            : `<p>Your shirt should be there by now, and if it is, you&rsquo;ve seen the number on the back. That number is your kid. Enter it at <a href="${SITE_URL}" style="color: #D4A843; font-weight: bold;">beanumber.org</a> to meet them.</p>
               <p>Your sponsorship is already supporting school fees, meals, and medical care at the campus.</p>`
          }
          <p>When you enter your number, your sponsor view unlocks right on that page: updates, photos, and the gear with your number on it. Your browser remembers you after that, so there's no separate login to keep track of.</p>
          <p>Kevin</p>
        `),
      };
    }

    case 2:
      return {
        subject: "Two weeks as a sponsor",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>You&rsquo;ve been sponsoring for about two weeks now, and I wanted to give you a picture of what that looks like on the ground.</p>
          <p>Your $25 this month went toward school fees, breakfast and lunch every day, and a nurse on campus whenever the kids needed one. That&rsquo;s what sponsorship looks like in practice, and it happens every month you&rsquo;re here.</p>
          <p>Your first update from the campus should be coming soon. The team sends photos, report cards, and penpal letters from the kids, and they show up on your kid's page at <a href="${SITE_URL}" style="color: #D4A843; font-weight: bold;">beanumber.org</a> and by email.</p>
          <p>Kevin</p>
        `),
      };

    case 3:
      return {
        subject: "One month in",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>You bought ${multi ? `${numbers.length} shirts` : 'a shirt'} and signed up to sponsor in the same decision, and that decision has been supporting school fees, meals, and medical care for a full month now.</p>
          <p>If you know someone who&rsquo;d be into what we do, the best thing you can do is send them a text. Doesn&rsquo;t need to be a big deal, something like &ldquo;I sponsor a kid in Uganda through Be A Number, you should check it out.&rdquo; That&rsquo;s how most of our sponsors find us.</p>
          <p>Your kid's page has the latest updates whenever you want to check in.</p>
          <p>Kevin</p>
        `),
      };

    default:
      return null;
  }
}

// ── Monthly donor emails (not a sponsor, gave monthly via donate page) ──────

function monthlyDonorEmail(
  stage: number,
  donor: DripDonor
): { subject: string; html: string } | null {
  const { firstName } = donor;

  switch (stage) {
    case 0:
      return {
        subject: "Where your monthly donation goes",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>I wanted to reach out and let you know where your monthly donation goes.</p>
          <p>It goes to the campus in Northern Uganda. One campus, one team on the ground. We built a school for 380 kids, a medical clinic that has treated more than 700 patients, and vocational programs where 60 women are learning trades. Your gift each month supports meals for kids who might not eat otherwise, school fees that keep them in class, and a medical clinic that serves the whole community.</p>
          <p>I&rsquo;ll keep you in the loop on what&rsquo;s happening at the campus.</p>
          <p>Kevin</p>
        `),
      };

    case 1:
      return {
        subject: "How things work at the campus",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>I wanted to give you a better picture of how things work on the ground, since your monthly gift is part of what makes it all run.</p>
          <p>Every child at the campus has a number, and that number goes on a shirt. When someone buys that shirt or sponsors that child, they get connected to a real kid by name. The sponsor gets a penpal, monthly photos, report cards, and campus updates. The kid knows their sponsor. Nobody is a line in a spreadsheet here.</p>
          <p>Your monthly gift is what keeps the whole campus going: the meals, the teachers, the clinic. Without monthly donors, none of the rest of it would work.</p>
          <p>If you want a shirt with a specific kid&rsquo;s number on it, you can <a href="${SITE_URL}/shirts" style="color: #D4A843; font-weight: bold;">get one here</a>. The number-to-name reveal happens when the shirt arrives.</p>
          <p>Kevin</p>
        `),
      };

    case 2:
      return {
        subject: "One more thing I want to put in front of you",
        html: wrapEmail(`
          <p style="margin-top: 0;">Hey ${firstName},</p>
          <p>Your monthly gift keeps the campus running, and I&rsquo;m thankful for it. One more thing I want to mention, then I&rsquo;ll let you go.</p>
          <p>Sponsorship is the other side of how people give to us. $25 a month connects you to one specific kid at the campus by name. The kid knows yours. You get letters, photos, and report cards from them. Same campus, same kids, plus a real relationship with one of them by name.</p>
          <p>If you ever want to add that piece, you can get a Shirt at <a href="${SITE_URL}/shirts" style="color: #D4A843; font-weight: bold;">beanumber.org/shirts</a>. Every Shirt has a Number and every Number is a kid. No pressure if monthly giving is the right shape for you. What you&rsquo;re already giving keeps a lot of lights on.</p>
          <p style="text-align: center; margin: 24px 0;">
            <a href="${SITE_URL}/shirts" style="display: inline-block; background: #D4A843; color: #0d0d0d; font-weight: bold; text-decoration: none; padding: 14px 32px; font-size: 15px; letter-spacing: 0.05em;">GET A SHIRT</a>
          </p>
          <p>From here on out, when you hear from me it&rsquo;ll be the monthly newsletter from the campus. Thank you for being part of this.</p>
          <p>God bless,<br>Kevin</p>
        `),
      };

    default:
      return null;
  }
}

// ── Pipeline router ─────────────────────────────────────────────────────────

function getEmailForPipeline(
  pipeline: string,
  stage: number,
  donor: DripDonor
): { subject: string; html: string } | null {
  switch (pipeline) {
    case 'shirt_nurture':           return shirtNurtureEmail(stage, donor);
    case 'shirt_nurture_inperson':  return shirtNurtureEmail(stage, donor);
    case 'sponsor_onboard':         return sponsorOnboardEmail(stage, donor);
    case 'donor_convert':           return donorConvertEmail(stage, donor);
    case 'shirt_sponsor':    return shirtSponsorEmail(stage, donor);
    case 'monthly_donor':    return monthlyDonorEmail(stage, donor);
    default:                 return null;
  }
}

// ── Postgres helpers ─────────────────────────────────────────────────────────

async function getDripDonorsDue(): Promise<DripDonor[]> {
  // Equivalent of the old Airtable filter:
  //   AND( DripPipeline != BLANK, DripNextSend != BLANK,
  //        IS_BEFORE(DripNextSend, DATEADD(TODAY(), 1, 'day')) )
  // i.e. dripNextSend <= today.
  const today = new Date().toISOString().split('T')[0];

  const rows = await db
    .select({
      id: donorsTable.id,
      email: donorsTable.email,
      name: donorsTable.name,
      pipeline: donorsTable.dripPipeline,
      dripStage: donorsTable.dripStage,
      dripChildName: donorsTable.dripChildName,
      dripShirtNumber: donorsTable.dripShirtNumber,
      dripMarketLocation: donorsTable.dripMarketLocation,
    })
    .from(donorsTable)
    .where(
      and(
        isNotNull(donorsTable.dripPipeline),
        isNotNull(donorsTable.dripNextSend),
        lte(donorsTable.dripNextSend, today)
      )
    )
    // Longest-waiting first, so with more than 50 due nobody is
    // passed over day after day.
    .orderBy(asc(donorsTable.dripNextSend), asc(donorsTable.id))
    .limit(50);

  return rows
    .filter(r => r.email && r.pipeline)
    .map(r => ({
      donorId: r.id,
      email: r.email,
      firstName: heyName(r.name),
      pipeline: r.pipeline as string,
      dripStage: r.dripStage ?? 0,
      childName: r.dripChildName || '',
      shirtNumber: r.dripShirtNumber || '',
      marketLocation: r.dripMarketLocation || '',
    }));
}

async function advanceDripStage(
  donorId: string,
  newStage: number,
  nextSendDate: string | null
): Promise<void> {
  if (nextSendDate) {
    await db
      .update(donorsTable)
      .set({
        dripStage: newStage,
        dripNextSend: nextSendDate,
        updatedAt: new Date(),
      })
      .where(sql`${donorsTable.id} = ${donorId}`);
  } else {
    // Sequence complete — clear drip fields. Keep dripChildName +
    // dripShirtNumber as analytics breadcrumbs.
    await db
      .update(donorsTable)
      .set({
        dripPipeline: null,
        dripStage: null,
        dripNextSend: null,
        updatedAt: new Date(),
      })
      .where(sql`${donorsTable.id} = ${donorId}`);
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
}

/** The first shirt email says the piece shipped; these pipelines wait for that to be true. */
const WAITS_FOR_SHIPPING = new Set(['shirt_nurture', 'shirt_sponsor']);
/** How long an unshipped piece can hold the first email back before it goes anyway. */
const PRINTFUL_WAIT_DAYS = 30;

/**
 * This buyer's pieces from the last PRINTFUL_WAIT_DAYS: whether any are
 * Printful, and whether one has not shipped yet. Printful prints to
 * order and can take a week or more in December, and an in-house tee
 * waits on Kevin's ship button, so "your shirt shipped" on a fixed day
 * could be false either way. A lookup failure waits for nothing.
 */
async function printfulState(email: string): Promise<{ any: boolean; unshipped: boolean; piece: DripDonor['piece'] }> {
  try {
    const since = new Date(Date.now() - PRINTFUL_WAIT_DAYS * 86400000);
    const rows = await db
      .select({
        source: fulfillments.fulfillmentSource,
        shipping: fulfillments.shipping,
        shippedAt: fulfillments.shippedAt,
        status: fulfillments.printfulStatus,
        productId: fulfillments.productId,
        notes: fulfillments.notes,
      })
      .from(fulfillments)
      .where(and(sql`lower(${fulfillments.buyerEmail}) = ${email.toLowerCase()}`, gte(fulfillments.createdAt, since)))
      // A reorder is a second shirt with a number they already hold. It
      // is not the piece the drip is about, and it holds nothing back.
      .then(all => all.filter(r => !notesSayReorder(r.notes)));
    const pf = rows.filter(r => r.source === 'printful');
    const piece = dripPiece(
      pf.map(r => ({ piece: pieceName(r.productId), where: numberPlace(r.productId), worn: isWorn(r.productId) }))
    );
    const unshipped = rows.some(r =>
      r.source === 'printful' ? !r.shippedAt && r.status !== 'canceled' : r.shipping === 'Not Shipped'
    );
    return { any: pf.length > 0, unshipped, piece };
  } catch (err: any) {
    console.warn('[Drip] Printful lookup failed:', err?.message || err);
    return { any: false, unshipped: false, piece: null };
  }
}

// ── Main handler ─────────────────────────────────────────────────────────────

export async function GET(request: NextRequest) {
  if (!validateCronAuth(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const today = new Date().toISOString().split('T')[0];
  console.log(`[Drip] Cron started: ${today}`);

  const due = await getDripDonorsDue();
  console.log(`[Drip] ${due.length} donor(s) due for drip email`);

  if (due.length === 0) {
    return NextResponse.json({ success: true, processed: 0 });
  }

  const results: Array<{
    email: string;
    stage: number;
    status: string;
  }> = [];

  // Anyone who clicked unsubscribe, on any of our emails, is off these
  // too. If the list cannot be read, nothing goes out today: the job
  // runs again tomorrow, and a day late beats emailing someone who
  // asked us to stop.
  let unsubscribed: Set<string>;
  try {
    unsubscribed = await emailsThatUnsubscribed(due.map(d => d.email));
  } catch (err: any) {
    console.error('[Drip] Could not read unsubscribes, sending nothing:', err?.message || err);
    return NextResponse.json({ success: false, processed: 0, error: 'unsubscribe list unavailable' }, { status: 500 });
  }
  // Every email carries the recipient's own unsubscribe link, and the
  // link is signed. With no signing secret set, no email could go, so
  // say so once and loudly instead of failing person by person.
  try {
    buildUnsubscribeUrl('check@beanumber.org', SITE_URL);
  } catch (err: any) {
    console.error('[Drip] Cannot make unsubscribe links, sending nothing:', err?.message || err);
    return NextResponse.json({ success: false, processed: 0, error: 'unsubscribe links unavailable' }, { status: 500 });
  }
  const { send: donors, skip } = splitUnsubscribed(due, unsubscribed);
  for (const d of skip) {
    // Take them out of the sequence so they are not picked up again.
    // A failed write here must not stop today's run: they are skipped
    // either way, and tomorrow's run tries the write again.
    try {
      await advanceDripStage(d.donorId, d.dripStage, null);
    } catch (err: any) {
      console.error('[Drip] Could not clear an unsubscribed sequence:', err?.message || err);
    }
    results.push({ email: d.email, stage: d.dripStage, status: 'unsubscribed' });
  }

  const fromEmail = getEmailConfig().fromEmail;

  for (const donor of donors) {
    const config = PIPELINE_CONFIGS[donor.pipeline];
    if (!config) {
      console.warn(`[Drip] Unknown pipeline "${donor.pipeline}" for ${donor.email}, skipping`);
      continue;
    }

    // What is true about this person today decides whether today's
    // email still fits them (src/lib/drip-rules.ts): a sponsor is not
    // asked to sponsor, someone with a shirt is not told to get one,
    // and nobody is asked twice. If their records cannot be read they
    // wait a day, because a day late beats the wrong email.
    let facts: DripFacts;
    try {
      facts = await getDripFacts(donor.email);
    } catch (err: any) {
      console.error(`[Drip] Could not read records for ${donor.email}, trying tomorrow:`, err?.message || err);
      try {
        await advanceDripStage(donor.donorId, donor.dripStage, addDays(today, 1));
      } catch (e: any) {
        console.error('[Drip] Could not move the date either:', e?.message || e);
      }
      results.push({ email: donor.email, stage: donor.dripStage, status: 'records unavailable' });
      continue;
    }
    const fit = fitsToday(donor.pipeline, donor.dripStage, facts);
    if (!fit.ok) {
      // The series ends for them here. A failed write must not stop
      // today's run: they are skipped either way and tried tomorrow.
      try {
        await advanceDripStage(donor.donorId, donor.dripStage, null);
      } catch (err: any) {
        console.error('[Drip] Could not end a series that no longer fits:', err?.message || err);
      }
      console.log(`[Drip] Ended ${donor.pipeline} for ${donor.email} before email ${donor.dripStage + 1}: ${fit.why}`);
      results.push({ email: donor.email, stage: donor.dripStage, status: `ended: ${fit.why}` });
      continue;
    }

    if (donor.pipeline === 'shirt_sponsor' || donor.pipeline === 'shirt_nurture') {
      const pf = await printfulState(donor.email);
      donor.printful = pf.any;
      donor.piece = pf.piece;
      // Not shipped yet: the first email ("your shirt shipped") waits a day.
      if (donor.dripStage === 0 && WAITS_FOR_SHIPPING.has(donor.pipeline) && pf.unshipped) {
        await advanceDripStage(donor.donorId, 0, addDays(today, 1));
        results.push({ email: donor.email, stage: 0, status: 'waiting for Printful to ship' });
        continue;
      }
    }

    const written = getEmailForPipeline(donor.pipeline, donor.dripStage, donor);
    // Written for tees: a hoodie, tote, mug or sticker buyer reads their own piece.
    const p = donor.piece;
    const emailContent =
      written && p
        ? { ...written, subject: swapPieceWords(written.subject, p.piece, p.where, p.worn), html: swapPieceWords(written.html, p.piece, p.where, p.worn) }
        : written;

    if (!emailContent) {
      // Past the last stage — clear drip.
      await advanceDripStage(donor.donorId, donor.dripStage, null);
      results.push({ email: donor.email, stage: donor.dripStage, status: 'completed' });
      continue;
    }

    try {
      // Their own unsubscribe link, in the footer and in the headers
      // (Gmail and Outlook show their own button from those). If the
      // link cannot be made, the email does not go and the stage stays.
      const unsubscribeUrl = buildUnsubscribeUrl(donor.email, SITE_URL);
      const result = await sendEmail({
        to: { email: donor.email, name: donor.firstName },
        from: { email: fromEmail, name: 'Kevin at Be A Number' },
        subject: emailContent.subject,
        html: withUnsubscribeLink(emailContent.html, unsubscribeUrl),
        // The plain-text copy drops every link, so the address is spelled out.
        text: `${stripHtml(emailContent.html)}\n\nUnsubscribe: ${unsubscribeUrl}`,
        headers: unsubscribeHeaders(unsubscribeUrl),
      });

      // The record of what went to whom, read back by the rules so
      // nobody gets the same ask twice. A failed write here must not
      // undo a sent email.
      if (result.success) {
        try {
          await mirrorCommunication({
            recipientEmail: donor.email,
            subject: emailContent.subject,
            status: 'Sent',
            emailType: dripLogType(donor.pipeline, donor.dripStage, config.maxStages),
          });
        } catch (err: any) {
          console.error('[Drip] Sent, but could not write the record of it:', err?.message || err);
        }
      }

      // An email that did not go leaves the person on the same email,
      // tried again tomorrow. It used to move them on anyway, so a
      // failed send was an email they never got.
      const step = afterSend(result.success, donor.dripStage, config.maxStages, config.gaps[donor.dripStage]);
      await advanceDripStage(donor.donorId, step.stage, step.nextInDays === null ? null : addDays(today, step.nextInDays));

      results.push({
        email: donor.email,
        stage: donor.dripStage,
        status: result.success ? 'sent' : 'failed',
      });

      console.log(
        `[Drip] ${result.success ? 'Sent' : 'FAILED'} ${donor.pipeline} stage ${donor.dripStage + 1}/${config.maxStages} to ${donor.email}`
      );
    } catch (err: any) {
      console.error(`[Drip] Error processing ${donor.email}:`, err?.message || err);
      results.push({ email: donor.email, stage: donor.dripStage, status: 'error' });
    }
  }

  console.log(`[Drip] Cron complete. Processed ${results.length} donor(s).`);

  return NextResponse.json({
    success: true,
    processed: results.length,
    results,
  });
}
