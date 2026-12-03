import Link from 'next/link';
import type { NumberDedication } from '@/lib/number-dedications';

/**
 * Thank-you card for a number a group paid for (see
 * src/lib/number-dedications.ts). Sits where the viewer-state strip
 * sits, above the kid's photo. Gold stars because the first one was a
 * first grade class, and a gold star is what a first grader works for.
 */

// x/y in percent of the card, size in px, delay for the twinkle.
const STARS: Array<{ x: number; y: number; s: number; r: number; o: number; d: string }> = [
  { x: 4, y: 14, s: 18, r: -12, o: 0.9, d: '0s' },
  { x: 11, y: 70, s: 12, r: 18, o: 0.55, d: '1.1s' },
  { x: 19, y: 34, s: 9, r: 0, o: 0.4, d: '2.3s' },
  { x: 27, y: 86, s: 14, r: -20, o: 0.7, d: '0.6s' },
  { x: 72, y: 12, s: 11, r: 10, o: 0.5, d: '1.8s' },
  { x: 80, y: 78, s: 16, r: 24, o: 0.8, d: '0.3s' },
  { x: 88, y: 40, s: 10, r: -8, o: 0.45, d: '2.7s' },
  { x: 95, y: 16, s: 20, r: 14, o: 0.95, d: '1.4s' },
  { x: 93, y: 88, s: 9, r: 0, o: 0.35, d: '0.9s' },
  { x: 2, y: 92, s: 10, r: 30, o: 0.4, d: '2s' },
];

const STAR_POINTS = '12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26';

function Star({ size, className, style }: { size: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={className} style={style}>
      <polygon points={STAR_POINTS} fill="#D4A843" />
    </svg>
  );
}

export function NumberDedicationCard({
  dedication,
  shirtNumber,
  showClaimLink,
}: {
  dedication: NumberDedication;
  shirtNumber: number;
  showClaimLink: boolean;
}) {
  return (
    <section
      aria-label={`Thank you, ${dedication.thanked}`}
      className="relative overflow-hidden bg-[#0d0d0d] border-t-4 border-[#D4A843] mb-8 md:mb-10 px-6 py-9 md:px-12 md:py-12 text-center"
    >
      {/* The number, huge and faint, behind everything. */}
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 flex items-center justify-center text-[#D4A843]/[0.06] font-bold leading-none text-[9rem] md:text-[13rem]"
        style={{ fontFamily: 'var(--font-lora), serif' }}
      >
        #{shirtNumber}
      </span>

      {STARS.map((st, i) => (
        <Star
          key={i}
          size={st.s}
          className="absolute motion-safe:animate-pulse"
          style={{
            left: `${st.x}%`,
            top: `${st.y}%`,
            opacity: st.o,
            transform: `translate(-50%, -50%) rotate(${st.r}deg)`,
            animationDelay: st.d,
            animationDuration: '3s',
          }}
        />
      ))}

      <div className="relative">
        <p className="flex items-center justify-center gap-2 text-[11px] md:text-xs font-bold uppercase tracking-[0.3em] text-[#D4A843] mb-4">
          <Star size={10} />
          {dedication.eyebrow}
          <Star size={10} />
        </p>
        <p
          className="text-white text-2xl md:text-4xl leading-tight text-balance"
          style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 700 }}
        >
          Thank you,
          <br />
          <span className="text-[#D4A843]">{dedication.thanked}!</span>
        </p>
        <p className="mt-4 text-[15px] md:text-base leading-relaxed text-white/75 max-w-lg mx-auto text-pretty">
          {dedication.body}
        </p>
        {showClaimLink ? (
          <Link
            href={`/signin?n=${shirtNumber}`}
            className="inline-block mt-6 text-xs font-bold uppercase tracking-wider text-[#D4A843] hover:text-white transition-colors"
          >
            {dedication.claimLabel} &rarr;
          </Link>
        ) : null}
      </div>
    </section>
  );
}
