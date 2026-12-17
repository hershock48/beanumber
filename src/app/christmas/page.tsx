import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { BANNavigation } from '@/components/BANNavigation';
import { BANFooter } from '@/components/BANFooter';
import { ChristmasGiveBox } from './ChristmasGiveBox';
import { ShareChristmas } from './ShareChristmas';
import { CHRISTMAS, christmasClosesLabel, christmasIsOpen } from '@/lib/christmas';

const SHARE = {
  title: '$30 buys a kid new clothes and shoes for Christmas',
  description:
    'Most of the kids at Hope Bridge come from farming families who have to choose between food and clothes. This Christmas, every kid gets a present.',
};

export const metadata: Metadata = {
  alternates: { canonical: '/christmas' },
  title: 'Christmas at the campus',
  description:
    'This Christmas, $30 buys a kid at Hope Bridge a set of clothes and a pair of shoes. Most of them come from farming families who have to choose between food and clothes.',
  openGraph: {
    ...SHARE,
    images: [{ url: '/images/story/kids-hugging.jpg', width: 2400, height: 1800 }],
  },
  // Without its own, X and other apps show the home page's words and photo.
  twitter: { card: 'summary_large_image', ...SHARE, images: ['/images/story/kids-hugging.jpg'] },
};

// Rendered per request so the page flips to "closed" on the close date.
export const dynamic = 'force-dynamic';

const lora = { fontFamily: 'var(--font-lora), serif', fontWeight: 600 } as const;

// The campaign landing page, linked from Facebook, the newsletter and
// anywhere there is no kid in view. On a phone the photo, the line,
// and the buttons all sit on the first screen; the story
// comes after for anyone who wants it.
export default async function ChristmasPage() {
  const open = christmasIsOpen();

  return (
    <div className="min-h-screen bg-[#FFF8F0]">
      <BANNavigation currentPath="/donate" />

      <main className="max-w-2xl mx-auto pb-16">
        <div className="md:px-5 md:pt-10">
          <Image
            src="/images/story/kids-hugging.jpg"
            alt="Four kids at Hope Bridge standing with their arms around each other"
            width={2400}
            height={1800}
            priority
            sizes="(min-width: 768px) 672px, 100vw"
            className="w-full h-auto"
          />
        </div>

        <div className="px-5 pt-6 md:pt-8">
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-3">
            Christmas {CHRISTMAS.year}
          </p>
          <h1 className="text-3xl md:text-[42px] text-[#0d0d0d] leading-tight mb-3" style={lora}>
            $30 buys a kid new clothes and shoes for Christmas.
          </h1>
          <p className="text-base md:text-lg text-[#555] leading-relaxed mb-6">
            Most of the kids at Hope Bridge come from farming families who have to choose between
            food and clothes. This Christmas, every one of them gets a present.
          </p>

          {open ? (
            <ChristmasGiveBox
              amounts={CHRISTMAS.amounts}
              perKidCost={CHRISTMAS.perKidCost}
              customMin={CHRISTMAS.customMin}
              customMax={CHRISTMAS.customMax}
              designation={`${CHRISTMAS.designation} Gifts close ${christmasClosesLabel()}.`}
              tone="light"
            />
          ) : (
            <div className="bg-white border border-[#e8e0d4] p-6 text-center">
              <p className="text-[#555] leading-relaxed mb-5">
                Christmas gifts closed on {christmasClosesLabel()}. Photos of the kids in their new
                clothes and shoes will be on every kid&rsquo;s page.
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
            Why clothes and shoes
          </h2>
          <div className="space-y-4 text-[#444] leading-relaxed">
            <p>
              Most of the kids at Hope Bridge come from poor farming families, and most years
              there isn&rsquo;t enough for both food and clothes. Food comes first. New clothes and
              shoes are a luxury.
            </p>
            <p>
              So a set of clothes and a pair of shoes of their own is a big Christmas, and the kids
              are going to be excited. $30 covers one kid. Every gift goes into one fund and every
              kid gets the same present, so nobody is left out.
            </p>
          </div>
        </section>

        <section className="px-5 mt-10">
          <h2 className="text-2xl text-[#0d0d0d] mb-4" style={lora}>
            You&rsquo;ll see them wear it
          </h2>
          <p className="text-[#444] leading-relaxed mb-6">
            We&rsquo;re on the campus over New Year. Photos of the kids in their new clothes and
            shoes go on every kid&rsquo;s page.
          </p>
          <ShareChristmas />
        </section>
      </main>

      <BANFooter />
    </div>
  );
}
