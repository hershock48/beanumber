import type { Metadata } from 'next';
import Link from 'next/link';
import { BANNavigation } from '@/components/BANNavigation';
import { BANFooter } from '@/components/BANFooter';
import { ConfettiBurst } from '@/components/ConfettiBurst';
import { getViewerEmail } from '@/lib/sponsor-session';
import { welcomeFromCheckout, type SponsorWelcome } from '@/lib/sponsor-checkout-guard';
import { CANONICAL_ROSTER_MAX } from '@/lib/roster-config';
import { legacyIdForShirtNumber } from '@/lib/claim-resolve';
import { isNumberClaimedByOtherEmail } from '@/lib/db/queries';
import { ShareButton } from './ShareButton';

export const metadata: Metadata = {
  title: "Welcome, sponsor",
  description: "Your monthly sponsorship is active. Watch your inbox.",
  robots: { index: false, follow: false },
};

// Reads the finished checkout, so it is built per visit.
export const dynamic = 'force-dynamic';

/**
 * Who they just sponsored, read back from the Stripe checkout this
 * page was reached from (?session_id=). Until 2026-12-08 the page was
 * the same for everyone: no kid name and no way back to the kid, at
 * the one moment the sponsor most wants both. Any failure falls back
 * to the plain page; the sponsorship itself is recorded by the
 * webhook, never here.
 */
async function loadWelcome(sessionId: string | undefined): Promise<SponsorWelcome | null> {
  if (!sessionId || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return null;
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) return null;
  try {
    const StripeModule = (await import('stripe')).default;
    const stripe = new StripeModule(secretKey, { apiVersion: '2025-12-15.clover' });
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const welcome = welcomeFromCheckout(session);
    // A number above the roster is one shirt's own page, and it knows
    // only the email that holds that number. If someone else already
    // holds it, this payer became a co-sponsor and that page would
    // greet them as a stranger: name the kid, link nowhere.
    if (welcome?.number && welcome.number > CANONICAL_ROSTER_MAX) {
      const payer = session.customer_details?.email || session.customer_email || '';
      const heldByOther = payer
        ? await isNumberClaimedByOtherEmail(
            welcome.number,
            legacyIdForShirtNumber(welcome.number),
            payer
          ).catch(() => false)
        : false;
      if (heldByOther) return { ...welcome, number: null };
    }
    return welcome;
  } catch (err) {
    console.warn('[sponsor welcome] could not read the checkout:', err instanceof Error ? err.message : err);
    return null;
  }
}

export default async function SponsorWelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string | string[] }>;
}) {
  const params = await searchParams;
  const sessionId = Array.isArray(params.session_id) ? params.session_id[0] : params.session_id;
  const [welcome, viewerEmail] = await Promise.all([
    loadWelcome(sessionId),
    getViewerEmail().catch(() => null),
  ]);
  const first = welcome?.firstName ?? null;
  // Signed in (a brand-new sponsor is signed in on the way here, by
  // /api/sponsor/after-checkout): straight to the kid. Not signed in
  // means we already knew this email, and a typed email must not open
  // an account. The welcome email's link signs them in; the button is
  // the other way in.
  const kidLink = welcome?.number
    ? viewerEmail
      ? { href: `/children/${welcome.number}`, label: `Go to ${first}’s page`, note: null as string | null }
      : {
          href: `/signin?n=${welcome.number}`,
          label: `Sign in to ${first}’s page`,
          note: `Or open the welcome email we sent you. Its link takes you to ${first}’s page already signed in.`,
        }
    : null;

  return (
    <div className="min-h-screen bg-[#FFF8F0]">
      <ConfettiBurst />
      <BANNavigation currentPath="/sponsor/welcome" />

      <main className="py-24 px-6">
        <div className="max-w-2xl mx-auto">
          {/* Hero */}
          <div className="text-center mb-12">
            <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.3em] mb-6">
              Sponsorship Active
            </p>
            <h1
              className="text-4xl md:text-5xl text-[#0d0d0d] mb-6 leading-tight text-balance"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              {first ? `You’re ${first}’s sponsor now.` : 'Your sponsorship is active.'}
            </h1>

            <p className="text-lg text-[#555] leading-relaxed mb-6">
              Your $25 a month supports the campus where {first ?? 'your kid'} goes
              to school, eats two meals a day, and gets medical care.
            </p>

            <p className="text-[#777] leading-relaxed">
              A welcome email from Kevin is on its way now with a link
              to {first ? `${first}’s` : 'your kid’s'} page. That page is where you write
              to {first ?? 'them'}, and where their handwritten replies, photos, and
              report cards show up.
            </p>

            {kidLink && (
              <div className="mt-8">
                <Link
                  href={kidLink.href}
                  className="inline-block px-8 py-4 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors"
                >
                  {kidLink.label} &rarr;
                </Link>
                {kidLink.note && (
                  <p className="text-xs text-[#888] mt-3">{kidLink.note}</p>
                )}
              </div>
            )}
          </div>

          {/* What your $25 supports each month */}
          <div className="bg-white border border-[#e8e0d4] p-7 md:p-8 mb-8">
            <h3
              className="text-lg text-[#0d0d0d] mb-4"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              What your $25 supports each month
            </h3>
            <div className="space-y-3 text-[#555] text-sm leading-relaxed">
              <div className="flex gap-3 items-start">
                <span className="text-[#D4A843] font-bold flex-shrink-0 mt-0.5">·</span>
                <span>School fees, uniforms, and supplies so they stay enrolled</span>
              </div>
              <div className="flex gap-3 items-start">
                <span className="text-[#D4A843] font-bold flex-shrink-0 mt-0.5">·</span>
                <span>Two meals a day on campus</span>
              </div>
              <div className="flex gap-3 items-start">
                <span className="text-[#D4A843] font-bold flex-shrink-0 mt-0.5">·</span>
                <span>Medical care through the on-site clinic</span>
              </div>
              <div className="flex gap-3 items-start">
                <span className="text-[#D4A843] font-bold flex-shrink-0 mt-0.5">·</span>
                <span>A local mentor who checks in on them weekly</span>
              </div>
            </div>
          </div>

          {/* What happens next */}
          <div className="bg-white border border-[#e8e0d4] p-7 md:p-8 mb-8">
            <h3
              className="text-lg text-[#0d0d0d] mb-4"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              What happens next
            </h3>
            <div className="space-y-4 text-left">
              <div className="flex gap-4 items-start">
                <span
                  className="text-[#D4A843] font-bold text-sm mt-0.5 flex-shrink-0 w-6"
                  style={{ fontFamily: 'var(--font-lora), serif' }}
                >
                  I
                </span>
                <p className="text-[#666] text-sm leading-relaxed">
                  Your welcome email from Kevin is on its way now.
                </p>
              </div>
              <div className="flex gap-4 items-start">
                <span
                  className="text-[#D4A843] font-bold text-sm mt-0.5 flex-shrink-0 w-6"
                  style={{ fontFamily: 'var(--font-lora), serif' }}
                >
                  II
                </span>
                <p className="text-[#666] text-sm leading-relaxed">
                  The team at the campus tells {first ?? 'your kid'} they have a
                  sponsor. They will ask who you are, so reply to that email
                  with a first note and we will pass it on.
                </p>
              </div>
              <div className="flex gap-4 items-start">
                <span
                  className="text-[#D4A843] font-bold text-sm mt-0.5 flex-shrink-0 w-6"
                  style={{ fontFamily: 'var(--font-lora), serif' }}
                >
                  III
                </span>
                <p className="text-[#666] text-sm leading-relaxed">
                  The campus newsletter starts arriving each month, and we email
                  you whenever {first ?? 'your penpal'} writes back or something new
                  lands on their page.
                </p>
              </div>
            </div>
          </div>

          {/* Tell someone + Follow the story */}
          <div className="bg-white border border-[#e8e0d4] p-7 md:p-8 mb-8">
            <div className="flex flex-col sm:flex-row gap-6 sm:gap-8">
              {/* Tell someone */}
              <div className="flex-1">
                <h3
                  className="text-lg text-[#0d0d0d] mb-2"
                  style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
                >
                  Tell someone
                </h3>
                <p className="text-[#666] text-sm leading-relaxed mb-4">
                  Know someone who&rsquo;d care about this? Share it however you want: text, DM, post.
                </p>
                <ShareButton />
              </div>

              {/* Divider */}
              <div className="hidden sm:block w-px bg-[#e8e0d4]" />
              <div className="sm:hidden h-px bg-[#e8e0d4]" />

              {/* Follow the story */}
              <div className="flex-1">
                <h3
                  className="text-lg text-[#0d0d0d] mb-2"
                  style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
                >
                  Follow the story
                </h3>
                <p className="text-[#666] text-sm leading-relaxed mb-4">
                  See the kids, the campus, the shirts in the wild.
                </p>
                <div className="flex flex-wrap gap-3">
                  <a
                    href="https://instagram.com/beanumber_"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 border border-[#e8e0d4] text-[#0d0d0d] text-sm font-semibold hover:border-[#D4A843]/50 transition-colors"
                  >
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                    </svg>
                    Instagram
                  </a>
                  <a
                    href="https://www.facebook.com/beanumber"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 border border-[#e8e0d4] text-[#0d0d0d] text-sm font-semibold hover:border-[#D4A843]/50 transition-colors"
                  >
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                    </svg>
                    Facebook
                  </a>
                  <a
                    href="https://www.tiktok.com/@beanumber"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 border border-[#e8e0d4] text-[#0d0d0d] text-sm font-semibold hover:border-[#D4A843]/50 transition-colors"
                  >
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 00-.79-.05A6.34 6.34 0 003.15 15.2a6.34 6.34 0 0010.86 4.48 6.3 6.3 0 001.86-4.49V8.76a8.26 8.26 0 004.84 1.56v-3.45a4.85 4.85 0 01-1.12-.18z"/>
                    </svg>
                    TikTok
                  </a>
                </div>
              </div>
            </div>
          </div>

          {/* Sign-off + bottom nav */}
          <div className="text-center">
            <div className="w-8 h-px bg-[#D4A843] mx-auto mb-8" />

            <p className="text-[#555] leading-relaxed mb-1">
              Thanks for being a part of this.
            </p>
            <p className="font-semibold text-[#0d0d0d] mb-8">Kevin</p>

            <div className="flex flex-col sm:flex-row gap-4 justify-center mb-8">
              {kidLink ? (
                <Link
                  href={kidLink.href}
                  className="px-8 py-4 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors"
                >
                  {kidLink.label}
                </Link>
              ) : (
                <a
                  href={viewerEmail ? '/me' : '/impact'}
                  className="px-8 py-4 bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider text-sm hover:bg-[#c49a3a] transition-colors"
                >
                  {viewerEmail ? 'Your campus' : 'See the Impact'}
                </a>
              )}
              <a
                href="/founder"
                className="px-8 py-4 bg-transparent text-[#0d0d0d] font-bold uppercase tracking-wider text-sm border border-[#e8e0d4] hover:border-[#D4A843]/50 transition-colors"
              >
                Read the Story
              </a>
            </div>

            <p className="text-[#888] text-xs">
              Cancel anytime from the sponsor portal, no questions asked.
            </p>
          </div>
        </div>
      </main>

      <BANFooter />
    </div>
  );
}
