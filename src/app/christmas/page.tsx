import type { Metadata } from 'next';
import Link from 'next/link';
import { BANNavigation } from '@/components/BANNavigation';
import { BANFooter } from '@/components/BANFooter';
import { ChristmasGiftCard } from '../children/[number]/ChristmasGiftCard';
import { CHRISTMAS, christmasClosesLabel, christmasIsOpen } from '@/lib/christmas';
import { christmasRaised } from '@/lib/christmas-progress';

export const metadata: Metadata = {
  title: 'Christmas at the campus',
  description:
    'This Christmas every gift goes to a new classroom at Hope Bridge, so the kids who graduated can keep learning.',
};

// Live total for the progress bar.
export const dynamic = 'force-dynamic';

// The campaign landing page. Linked from the newsletter and social,
// and anywhere there is no kid in view. Sponsors reading on their
// kid's page already have the card there, with the kid's name on it.
export default async function ChristmasPage() {
  const open = christmasIsOpen();
  const raised = open ? await christmasRaised() : 0;

  return (
    <div className="min-h-screen bg-[#FFF8F0]">
      <BANNavigation currentPath="/donate" />

      <main className="max-w-2xl mx-auto px-5 py-12 md:py-20">
        <div className="text-center mb-10">
          <p className="text-xs font-bold uppercase tracking-[0.3em] text-[#D4A843] mb-5">
            Christmas {CHRISTMAS.year}
          </p>
          <h1
            className="text-4xl md:text-5xl text-[#0d0d0d] mb-5 leading-tight"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            This Christmas we&rsquo;re building a classroom.
          </h1>
          <p className="text-lg text-[#555] leading-relaxed">
            Hope Bridge has {CHRISTMAS.kidCount} kids and not enough rooms for all of them to keep
            going next year. Every Christmas gift goes to a new classroom block.
          </p>
        </div>

        {open ? (
          <ChristmasGiftCard
            year={CHRISTMAS.year}
            amounts={CHRISTMAS.amounts}
            perKidCost={CHRISTMAS.perKidCost}
            raised={raised}
            goal={CHRISTMAS.goal}
            closesOnLabel={christmasClosesLabel()}
            designation={CHRISTMAS.designation}
          />
        ) : (
          <div className="bg-white border border-[#e8e0d4] p-7 md:p-8 text-center">
            <p className="text-[#555] leading-relaxed mb-5">
              Christmas gifts closed on {christmasClosesLabel()}. Photos of the classroom going up
              will be on every kid&rsquo;s page.
            </p>
            <Link
              href="/news"
              className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-10 hover:bg-[#c49a3a] transition-colors"
            >
              Campus news
            </Link>
          </div>
        )}

        <div className="mt-10 bg-white border border-[#e8e0d4] p-7 md:p-8">
          <h2
            className="text-lg text-[#0d0d0d] mb-4"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            Why a classroom and not presents
          </h2>
          <div className="space-y-3 text-[#555] text-sm leading-relaxed">
            <p>
              We asked Simon, who runs the campus, what the kids need most this Christmas. He said
              a classroom. Hope Bridge graduated its first top class in November, and without
              another room some of those kids have nowhere to go next year.
            </p>
            <p>
              The kids need shoes and clothes too. If we raise more than the classroom costs, the
              rest buys them.
            </p>
            <p>
              We&rsquo;re on the campus over New Year. Photos of the site, and then of the
              classroom going up, go on every kid&rsquo;s page.
            </p>
          </div>
        </div>
      </main>

      <BANFooter />
    </div>
  );
}
