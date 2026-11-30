import type { Metadata } from 'next';
import Link from 'next/link';
import { BANNavigation } from '@/components/BANNavigation';
import { BANFooter } from '@/components/BANFooter';
import { ConfettiBurst } from '@/components/ConfettiBurst';
import { CHRISTMAS, christmasClosesLabel } from '@/lib/christmas';

export const metadata: Metadata = {
  title: 'Thank you for the classroom',
  description: 'Your Christmas gift goes to the new classroom block at Hope Bridge.',
};

export default async function ChristmasSuccess({
  searchParams,
}: {
  searchParams: Promise<{ n?: string }>;
}) {
  const { n } = await searchParams;
  const shirtNumber = n && /^\d+$/.test(n) ? Number(n) : null;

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
              Thank you. That&rsquo;s a share of the new classroom.
            </h1>
            <p className="text-lg text-[#555] leading-relaxed mb-6">
              Every Christmas gift this year goes to a new classroom block at Hope Bridge, so the kids
              who just graduated top class have somewhere to keep learning.
            </p>
            <p className="text-[#777] leading-relaxed">
              A tax-deductible receipt is on its way to your inbox.
            </p>
          </div>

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
                <span>Gifts close on {christmasClosesLabel()}. Then the fund goes to Simon in Omoro.</span>
              </div>
              <div className="flex gap-3 items-start">
                <span className="text-[#D4A843] font-bold flex-shrink-0 mt-0.5">&middot;</span>
                <span>We&rsquo;re on the campus over New Year. Photos of the site go up on every kid&rsquo;s page.</span>
              </div>
              <div className="flex gap-3 items-start">
                <span className="text-[#D4A843] font-bold flex-shrink-0 mt-0.5">&middot;</span>
                <span>Simon&rsquo;s team builds it, and the photos of it going up land on the kids&rsquo; pages too.</span>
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
                className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-10 hover:bg-[#c49a3a] transition-colors"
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
