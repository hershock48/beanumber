import type { Metadata } from 'next';
import { HomePageContent } from './HomePageContent';
import { getHomepageRoster } from '@/lib/homepage-roster';
import { NUMBER_LOCK_ON } from '@/lib/number-lock';
import { numberFrontier } from '@/lib/shirt-numbers';

// ISR: regenerate at most hourly. The kid carousel used to be
// client-fetched (blank slots + pop-in after hydration, nothing in
// the HTML for search engines); now it's server-rendered from the
// same roster source /api/children uses. Hourly regeneration keeps
// the page CDN-fast, picks up roster changes within the hour, and
// re-shuffles which kids lead the carousel — the old client-side
// per-visit shuffle traded first-paint for variety; per-hour is
// variety enough.
export const revalidate = 3600;

export const metadata: Metadata = {
  alternates: { canonical: '/' },
  title: "Be A Number | Every Number Is a Child",
  // A shirt buyer is not a sponsor (CLAUDE.md, rule 2). This used to
  // end "$25 gets you a shirt and sponsors a child for your first
  // month", which is what Google showed under the site's name.
  description: "Every Be A Number shirt carries a Number that belongs to a real child in Northern Uganda. Get a shirt from $25, type in your Number and meet them.",
  openGraph: {
    title: "Be A Number | Every Number Is a Child",
    description: "Every shirt carries a number. Every number is a child. Find yours and start a story.",
    images: ["/images/homepage/hero-community-group.jpg"],
  },
};

export default async function Home() {
  let roster: Awaited<ReturnType<typeof getHomepageRoster>> = [];
  try {
    roster = await getHomepageRoster();
  } catch (err) {
    // DB hiccup at regeneration time — render with an empty roster
    // (the carousel section hides itself) rather than failing the
    // whole homepage.
    console.warn('[home] roster fetch failed:', err);
  }
  // Server-side shuffle, once per regeneration. Fisher–Yates.
  const shuffled = [...roster];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  // The number the next shirt gets, for the line under the hero (the
  // same one the shop shows). The page reads it again in the browser,
  // so this is only what it starts with. A failed read hides the line.
  let nextNumber: number | null = null;
  if (NUMBER_LOCK_ON) {
    try {
      nextNumber = (await numberFrontier())?.nextUp ?? null;
    } catch (err) {
      console.warn('[home] next number read failed:', err);
    }
  }
  // Only what the page draws goes to the browser. The roster rows also
  // carry each kid's number, village and family notes, and all of it
  // used to ride along in the page source, where a face could be read
  // against its number. Nobody picks a kid (CLAUDE.md, rule 1).
  const cards = shuffled.map(c => ({
    id: c.id,
    first_name: c.first_name,
    display_name: c.display_name,
    age: c.age,
    grade_class: c.grade_class,
    photo_url: c.photo_url,
    fun_fact: c.fun_fact,
  }));
  return <HomePageContent initialChildren={cards} nextNumber={nextNumber} />;
}
