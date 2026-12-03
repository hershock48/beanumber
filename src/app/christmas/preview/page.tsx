import { notFound } from 'next/navigation';
import {
  ChristmasGiftCard,
  type ChristmasCardState,
} from '../../children/[number]/ChristmasGiftCard';
import { CHRISTMAS, christmasClosesLabel } from '@/lib/christmas';

// Dev-only: renders the kid-page card without a database so it can
// be eyeballed locally. ?card=write|sent|signin|none picks the
// Christmas card box state. 404s in production.
export default async function ChristmasPreview({
  searchParams,
}: {
  searchParams: Promise<{ card?: string }>;
}) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { card } = await searchParams;
  const cardState: ChristmasCardState =
    card === 'sent' || card === 'signin' || card === 'none' ? card : 'write';
  return (
    <div className="min-h-screen bg-[#FFF8F0] py-16 px-5">
      <div className="max-w-2xl mx-auto">
        <ChristmasGiftCard
          shirtNumber={14}
          firstName="Grace"
          year={CHRISTMAS.year}
          amounts={CHRISTMAS.amounts}
          perKidCost={CHRISTMAS.perKidCost}
          customMin={CHRISTMAS.customMin}
          customMax={CHRISTMAS.customMax}
          closesOnLabel={christmasClosesLabel()}
          designation={CHRISTMAS.designation}
          cardState={cardState}
          childRecordId="00000000-0000-0000-0000-000000000000"
          childIdLegacy={null}
        />
      </div>
    </div>
  );
}
