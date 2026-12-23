import Link from 'next/link';
import { ChristmasGiveBox } from '../../christmas/ChristmasGiveBox';
import { SendNoteComposer } from './SendNoteComposer';
import { ChristmasLights } from './ChristmasLights';

/**
 * Christmas at the campus: the seasonal card on /[N].
 *
 * One pooled fund buys every kid at Hope Bridge the same present, a
 * set of clothes and a pair of shoes, $30 a kid (src/lib/christmas.ts).
 * So "$30 buys {kid} a Christmas present" is true, and so is "and a
 * friend": the buttons are worded in the kid's name and every dollar
 * goes into the one fund. The number page is the giver's way in, so a
 * person holding #34 and #68 can give from each page.
 *
 * Under the buttons: write the kid a Christmas card, typed or a photo
 * of a handwritten one. It rides the penpal pipeline (Kevin approves,
 * the campus team delivers, the kid writes back) tagged as a Christmas
 * card. Anyone who holds or sponsors the number can send one, whether
 * they gave or not; /api/sponsor/notes enforces it.
 *
 * Hidden on departed kids' pages and once the campaign closes; the
 * server decides both and leaves this out of the tree.
 */
export type ChristmasCardState =
  /** Holds or sponsors this number, no card sent yet this year. */
  | 'write'
  /** Already sent this kid a card this year. */
  | 'sent'
  /** Signed out: might be the holder on a new device. */
  | 'signin'
  /** Signed in for a different number: no card box. */
  | 'none';

export function ChristmasGiftCard({
  shirtNumber,
  firstName,
  year,
  amounts,
  perKidCost,
  customMin,
  customMax,
  closesOnLabel,
  designation,
  cardState,
  childRecordId,
  childIdLegacy,
  part = 'all',
}: {
  /** 'ask' is the present ask with the lights, shown under the photo and name;
   *  'card' is the write-a-Christmas-card box, shown lower down. */
  part?: 'ask' | 'card' | 'all';
  shirtNumber: number;
  firstName: string;
  year: number;
  amounts: readonly number[];
  perKidCost: number;
  customMin: number;
  customMax: number;
  closesOnLabel: string;
  designation: string;
  cardState: ChristmasCardState;
  childRecordId: string;
  childIdLegacy: string | null;
}) {
  const showAsk = part !== 'card';
  const showCard = part !== 'ask' && cardState !== 'none';
  if (!showAsk && !showCard) return null;
  return (
    <section className="bg-[#1a1208] text-white p-7 md:p-8">
      {showAsk && (
        <>
      <ChristmasLights />
      <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#D4A843] mb-3">
        Christmas {year}
      </p>
      <h2
        className="text-2xl md:text-[28px] mb-3 leading-tight"
        style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
      >
        $30 buys {firstName} a Christmas present.
      </h2>
      <p className="text-[#d8cfc1] text-sm md:text-base leading-relaxed mb-5">
        A new set of clothes and a pair of shoes. Most of the kids at Hope Bridge come from farming
        families who have to choose between food and clothes, so new clothes are a luxury. Every
        kid gets the same present from one fund, so give for a friend of {firstName}&rsquo;s too
        and everyone on campus has a merry Christmas.{' '}
        <Link href="/christmas" className="underline underline-offset-4 text-white">
          See why
        </Link>
      </p>

      <ChristmasGiveBox
        shirtNumber={shirtNumber}
        firstName={firstName}
        amounts={amounts}
        perKidCost={perKidCost}
        customMin={customMin}
        customMax={customMax}
        designation={`${designation} Gifts close ${closesOnLabel}.`}
        tone="dark"
      />
        </>
      )}

      {showCard && (
        <div
          id="christmas-card"
          className={showAsk ? 'mt-7 pt-6 border-t border-[#3a2e1f] scroll-mt-24' : 'scroll-mt-24'}
        >
          <h3
            className="text-xl mb-2 leading-snug"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            Send {firstName} a Christmas card.
          </h3>
          <p className="text-[#d8cfc1] text-sm leading-relaxed mb-4">
            Type a note, or write a card by hand and upload a photo. The team at the campus hands
            it to {firstName}, and {firstName} writes back.
          </p>
          {cardState === 'write' ? (
            <SendNoteComposer
              childRecordId={childRecordId}
              childIdLegacy={childIdLegacy}
              firstName={firstName}
              christmasCard
            />
          ) : cardState === 'sent' ? (
            <p className="text-sm text-white leading-relaxed">
              Your Christmas card to {firstName} is on its way. We&rsquo;ll email you when{' '}
              {firstName} writes back.
            </p>
          ) : (
            <>
              <Link
                href={`/signin?n=${shirtNumber}`}
                className="inline-block bg-[#D4A843] hover:bg-[#c49a3a] text-[#0d0d0d] px-6 py-3 text-xs font-bold uppercase tracking-wider transition-colors"
              >
                Sign in to write {firstName} a card
              </Link>
              <p className="text-xs text-[#a89a85] mt-3 leading-relaxed">
                Cards come from whoever holds or sponsors #{shirtNumber}. Sign in with the email you
                used for the shirt.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
