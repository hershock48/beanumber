import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { BANNavigation } from '@/components/BANNavigation';
import { BANFooter } from '@/components/BANFooter';
import { ChristmasGiveBox } from './ChristmasGiveBox';
import { ShareChristmas } from './ShareChristmas';
import { CHRISTMAS, christmasClosesLabel, christmasIsOpen } from '@/lib/christmas';
import { christmasRaised } from '@/lib/christmas-progress';

export const metadata: Metadata = {
  title: 'Christmas at the campus',
  description:
    'For some of the kids at Hope Bridge, graduation was their last day of school. This Christmas every gift goes to building them a classroom.',
  openGraph: {
    title: 'This Christmas we’re building a classroom',
    description:
      'For some of the kids at Hope Bridge, graduation was their last day of school. $30 is one kid’s share.',
    images: [{ url: '/christmas/graduates-red-road.jpg', width: 1008, height: 567 }],
  },
};

// Live total for the progress bar.
export const dynamic = 'force-dynamic';

const lora = { fontFamily: 'var(--font-lora), serif', fontWeight: 600 } as const;

// The campaign landing page, linked from Facebook, the newsletter and
// anywhere there is no kid in view. On a phone the photo, the line,
// the progress and the buttons all sit on the first screen; the story
// comes after for anyone who wants it.
export default async function ChristmasPage() {
  const open = christmasIsOpen();
  const raised = open ? await christmasRaised() : 0;

  return (
    <div className="min-h-screen bg-[#FFF8F0]">
      <BANNavigation currentPath="/donate" />

      <main className="max-w-2xl mx-auto pb-16">
        <div className="md:px-5 md:pt-10">
          <Image
            src="/christmas/graduates-red-road.jpg"
            alt="Hope Bridge graduates in caps and gowns walking down a dirt road to their graduation"
            width={1008}
            height={567}
            priority
            className="w-full h-auto"
          />
        </div>

        <div className="px-5 pt-6 md:pt-8">
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-3">
            Christmas {CHRISTMAS.year}
          </p>
          <h1 className="text-3xl md:text-[42px] text-[#0d0d0d] leading-tight mb-3" style={lora}>
            For some of these kids, graduation was their last day of school.
          </h1>
          <p className="text-base md:text-lg text-[#555] leading-relaxed mb-6">
            There&rsquo;s no room at Hope Bridge for all of them to keep going next year. This
            Christmas every gift goes to building a new classroom.
          </p>

          {open ? (
            <ChristmasGiveBox
              amounts={CHRISTMAS.amounts}
              perKidCost={CHRISTMAS.perKidCost}
              kidCount={CHRISTMAS.kidCount}
              raised={raised}
              goal={CHRISTMAS.goal}
              customMin={CHRISTMAS.customMin}
              customMax={CHRISTMAS.customMax}
              designation={`${CHRISTMAS.designation} Gifts close ${christmasClosesLabel()}.`}
              tone="light"
            />
          ) : (
            <div className="bg-white border border-[#e8e0d4] p-6 text-center">
              <p className="text-[#555] leading-relaxed mb-5">
                Christmas gifts closed on {christmasClosesLabel()}. Photos of the classroom going
                up will be on every kid&rsquo;s page.
              </p>
              <Link
                href="/news"
                className="inline-block bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-10 hover:bg-[#c49a3a] transition-colors"
              >
                Campus news
              </Link>
            </div>
          )}
        </div>

        <section className="px-5 mt-14">
          <h2 className="text-2xl text-[#0d0d0d] mb-4" style={lora}>
            Why a classroom
          </h2>
          <figure className="mb-5">
            <Image
              src="/christmas/graduation-blackboard.jpg"
              alt="A graduate in a cap and gown writing on a chalkboard in front of the crowd"
              width={1008}
              height={567}
              className="w-full h-auto"
            />
            <figcaption className="text-xs text-[#777] mt-2">
              Graduation day at Hope Bridge, 27 November 2026.
            </figcaption>
          </figure>
          <div className="space-y-4 text-[#444] leading-relaxed">
            <p>
              We asked Simon, who runs the campus, what the kids need most this Christmas. He said
              a classroom. Hope Bridge graduated its first top class in November, and without
              another room some of those kids have nowhere to go next year.
            </p>
            <p>
              They need shoes and clothes too. If we raise more than the classroom costs, the rest
              buys them.
            </p>
          </div>
        </section>

        {CHRISTMAS.classroomFacts.length > 0 && (
          <section className="px-5 mt-10">
            <h2 className="text-2xl text-[#0d0d0d] mb-4" style={lora}>
              The classroom
            </h2>
            <ul className="space-y-2 text-[#444] leading-relaxed list-disc pl-5">
              {CHRISTMAS.classroomFacts.map(fact => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
          </section>
        )}

        <section className="px-5 mt-10">
          <h2 className="text-2xl text-[#0d0d0d] mb-4" style={lora}>
            You&rsquo;ll see it go up
          </h2>
          <p className="text-[#444] leading-relaxed mb-6">
            We&rsquo;re on the campus over New Year. Photos of the site, and then of the classroom
            going up, go on every kid&rsquo;s page.
          </p>
          <ShareChristmas />
        </section>
      </main>

      <BANFooter />
    </div>
  );
}
