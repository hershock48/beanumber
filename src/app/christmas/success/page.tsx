import type { Metadata } from 'next';
import Link from 'next/link';
import { BANNavigation } from '@/components/BANNavigation';
import { BANFooter } from '@/components/BANFooter';
import { ConfettiBurst } from '@/components/ConfettiBurst';
import { CHRISTMAS, christmasClosesLabel } from '@/lib/christmas';

export const metadata: Metadata = {
  title: 'Thank you for the Christmas present',
  description: 'Your Christmas gift buys clothes and shoes for the kids at Hope Bridge.',
};

export default async function ChristmasSuccess({
  searchParams,
}: {
  searchParams: Promise<{ n?: string; k?: string }>;
}) {
  const { n, k } = await searchParams;
  const shirtNumber = n && /^\d+$/.test(n) ? Number(n) : null;
  // The kid's first name, passed back from checkout. Name characters
  // only; anything else falls back to the number.
  const kidName =
    k && /^[\p{L}' .-]{1,40}$/u.test(k.trim())
      ? k.trim()
      : shirtNumber
        ? `#${shirtNumber}`
        : null;

  return (
    <div className="min-h-screen bg-[#FFF8F0]">
      <ConfettiBurst />
      <BANNavigation currentPath="/donate" />

      <main className="py-24 px-6">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-12">
            <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.3em] mb-6">
              Christmas {CHRISTMAS.year}
            </p>
            <h1
              className="text-4xl md:text-5xl text-[#0d0d0d] mb-6 leading-tight"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              Thank you. That&rsquo;s a Christmas present for a kid at Hope Bridge.
            </h1>
            <p className="text-lg text-[#555] leading-relaxed mb-6">
              Every Christmas gift this year buys a kid a set of clothes and a pair of shoes. Most of
              them come from farming families who have to choose between food and clothes.
            </p>
            <p className="text-[#777] leading-relaxed">
              A tax-deductible receipt is on its way to your inbox.
            </p>
          </div>

          {shirtNumber && kidName && (
            <div className="bg-[#1a1208] text-white p-7 md:p-8 mb-8">
              <h2
                className="text-2xl mb-3 leading-tight"
                style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
              >
                Now send {kidName} a Christmas card.
              </h2>
              <p className="text-[#d8cfc1] leading-relaxed mb-5">
                Type a note, or write a card by hand and upload a photo. The team at the campus hands
                it to {kidName}, and {kidName} writes back.
              </p>
              <Link
                href={`/children/${shirtNumber}#christmas-card`}
                className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-8 hover:bg-[#c49a3a] transition-colors"
              >
                Write {kidName} a card
              </Link>
            </div>
          )}

          <div className="bg-white border border-[#e8e0d4] p-7 md:p-8 mb-8">
            <h3
              className="text-lg text-[#0d0d0d] mb-4"
              style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
            >
              What happens next
            </h3>
            <div className="space-y-3 text-[#555] text-sm leading-relaxed">
              <div className="flex gap-3 items-start">
                <span className="text-[#D4A843] font-bold flex-shrink-0 mt-0.5">&middot;</span>
                <span>Gifts close on {christmasClosesLabel()}. Then the fund goes to Simon in Omoro, and his team buys the clothes and shoes.</span>
              </div>
              <div className="flex gap-3 items-start">
                <span className="text-[#D4A843] font-bold flex-shrink-0 mt-0.5">&middot;</span>
                <span>We&rsquo;re on the campus over New Year. Photos of the kids in their new clothes and shoes go up on every kid&rsquo;s page.</span>
              </div>
              <div className="flex gap-3 items-start">
                <span className="text-[#D4A843] font-bold flex-shrink-0 mt-0.5">&middot;</span>
                <span>{CHRISTMAS.designation}</span>
              </div>
            </div>
          </div>

          <div className="text-center">
            {shirtNumber ? (
              <Link
                href={`/children/${shirtNumber}`}
                className="text-sm text-[#555] underline underline-offset-4 hover:text-[#0d0d0d]"
              >
                Back to #{shirtNumber}
              </Link>
            ) : (
              <Link
                href="/news"
                className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-10 hover:bg-[#c49a3a] transition-colors"
              >
                Campus news
              </Link>
            )}
          </div>
        </div>
      </main>

      <BANFooter />
    </div>
  );
}
