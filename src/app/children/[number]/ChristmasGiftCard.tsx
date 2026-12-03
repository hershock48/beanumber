import Link from 'next/link';
import { ChristmasGiveBox } from '../../christmas/ChristmasGiveBox';

/**
 * Christmas at the campus: the seasonal card on /[N].
 *
 * One pooled fund: clothes and shoes for every kid at Hope Bridge, $30
 * a kid (see src/lib/christmas.ts). The card names the kid's school,
 * never says this gift goes to the kid on the page, says why in two
 * sentences and hands the giving to ChristmasGiveBox, the
 * same box /christmas uses, so both start the same checkout. The full
 * story and photos live on /christmas.
 *
 * Shown to everyone who can see the page (sponsor, holder, cold
 * visitor). Hidden on departed kids' pages and once the campaign
 * closes; the server decides both and leaves this out of the tree.
 */
export function ChristmasGiftCard({
  shirtNumber,
  firstName,
  year,
  amounts,
  perKidCost,
  kidCount,
  raised,
  goal,
  customMin,
  customMax,
  closesOnLabel,
  designation,
}: {
  shirtNumber: number;
  firstName: string;
  year: number;
  amounts: readonly number[];
  perKidCost: number;
  kidCount: number;
  raised: number;
  goal: number;
  customMin: number;
  customMax: number;
  closesOnLabel: string;
  designation: string;
}) {
  return (
    <section className="bg-[#1a1208] text-white p-7 md:p-8">
      <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-3">
        Christmas {year}
      </p>
      <h2
        className="text-2xl md:text-[28px] mb-3 leading-tight"
        style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
      >
        This Christmas, every kid at {firstName}&rsquo;s school gets new clothes and shoes.
      </h2>
      <p className="text-[#d8cfc1] text-sm md:text-base leading-relaxed mb-5">
        Most of them come from farming families who have to choose between food and clothes. $30
        buys one kid a set of clothes and a pair of shoes of their own.{' '}
        <Link href="/christmas" className="underline underline-offset-4 text-white">
          See why
        </Link>
      </p>

      <ChristmasGiveBox
        shirtNumber={shirtNumber}
        firstName={firstName}
        amounts={amounts}
        perKidCost={perKidCost}
        kidCount={kidCount}
        raised={raised}
        goal={goal}
        customMin={customMin}
        customMax={customMax}
        designation={`${designation} Gifts close ${closesOnLabel}.`}
        tone="dark"
      />
    </section>
  );
}
