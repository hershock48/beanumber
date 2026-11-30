import { notFound } from 'next/navigation';
import { ChristmasGiftCard } from '../../children/[number]/ChristmasGiftCard';
import { CHRISTMAS, christmasClosesLabel } from '@/lib/christmas';

// Dev-only: renders the kid-page card without a database so it can
// be eyeballed locally. ?raised=3600 shows the past-the-goal state.
// 404s in production.
export default async function ChristmasPreview({
  searchParams,
}: {
  searchParams: Promise<{ raised?: string }>;
}) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { raised } = await searchParams;
  const total = raised && /^\d+$/.test(raised) ? Number(raised) : 105;
  return (
    <div className="min-h-screen bg-[#FFF8F0] py-16 px-5">
      <div className="max-w-2xl mx-auto">
        <ChristmasGiftCard
          shirtNumber={14}
          firstName="Grace"
          year={CHRISTMAS.year}
          amounts={CHRISTMAS.amounts}
          perKidCost={CHRISTMAS.perKidCost}
          kidCount={CHRISTMAS.kidCount}
          raised={total}
          goal={CHRISTMAS.goal}
          customMin={CHRISTMAS.customMin}
          customMax={CHRISTMAS.customMax}
          closesOnLabel={christmasClosesLabel()}
          designation={CHRISTMAS.designation}
        />
      </div>
    </div>
  );
}
