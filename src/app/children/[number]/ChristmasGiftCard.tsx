import Link from 'next/link';
import { ChristmasGiveBox } from '../../christmas/ChristmasGiveBox';

/**
 * Christmas at the campus: the seasonal card on /[N].
 *
 * One fund, one shared gift: the new classroom block at Hope Bridge
 * (see src/lib/christmas.ts). The card names the kid's school, says
 * why in two sentences and hands the giving to ChristmasGiveBox, the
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
        This Christmas we&rsquo;re building {firstName}&rsquo;s school a new classroom.
      </h2>
      <p className="text-[#d8cfc1] text-sm md:text-base leading-relaxed mb-5">
        For some of the kids who graduated in November, that was their last day of school. There&rsquo;s
        no room for them to keep going next year.{' '}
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
