/**
 * A string of multicolored Christmas lights hung across the top of the
 * Christmas ask on /[N] (Kevin, 2026-12-03). The wire droops in swags;
 * each bulb hangs where the wire is. Every third bulb blinks a little,
 * on its own beat, and the rest glow steady. People who ask their
 * device for reduced motion get steady lights only.
 *
 * Pure markup and CSS, no client JS: the layout is computed once at
 * render from the same curve the wire is drawn with.
 */

import type { CSSProperties } from 'react';

const COLORS = ['#ff3b3b', '#2ecc71', '#ffd23f', '#3d8bff', '#ff5fd2'];
const BULBS = 13;
const SWAGS = 3;
/** Wire height at the hooks and at the bottom of each swag, in px. */
const TOP = 3;
const DROP = 20;

function wireY(t: number): number {
  // t in [0, 1] across the full width.
  return TOP + DROP * Math.sin(Math.PI * ((t * SWAGS) % 1));
}

export function ChristmasLights() {
  const points: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    points.push(`${(t * 100).toFixed(2)},${wireY(t).toFixed(2)}`);
  }

  const bulbs = Array.from({ length: BULBS }, (_, i) => {
    const t = (i + 0.5) / BULBS;
    return {
      left: t * 100,
      top: wireY(t),
      color: COLORS[i % COLORS.length],
      blink: i % 3 === 1,
      // Different beats so the blinking never lines up into a march.
      duration: 1.6 + ((i * 7) % 5) * 0.35,
      delay: ((i * 3) % 7) * 0.3,
      tilt: i % 2 === 0 ? -8 : 8,
    };
  });

  return (
    <div className="ban-lights relative h-12 -mx-7 md:-mx-8 -mt-7 md:-mt-8 mb-4" aria-hidden="true">
      <style>{`
        .ban-lights .bulb { box-shadow: 0 0 6px 1px var(--c), 0 0 14px 2px color-mix(in srgb, var(--c) 45%, transparent); }
        @media (prefers-reduced-motion: no-preference) {
          .ban-lights .bulb.blink { animation: ban-blink var(--d) ease-in-out var(--delay) infinite; }
        }
        @keyframes ban-blink {
          0%, 100% { opacity: 1; }
          45% { opacity: 1; }
          55% { opacity: 0.25; box-shadow: none; }
          75% { opacity: 0.25; box-shadow: none; }
        }
      `}</style>
      <svg
        className="absolute inset-x-0 top-0 w-full h-8"
        viewBox="0 0 100 32"
        preserveAspectRatio="none"
      >
        <polyline
          points={points.join(' ')}
          fill="none"
          stroke="#7d8c66"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {bulbs.map((b, i) => (
        <span
          key={i}
          className="absolute"
          style={{
            left: `${b.left}%`,
            top: `${b.top}px`,
            transform: `translateX(-50%) rotate(${b.tilt}deg)`,
            transformOrigin: 'top center',
          }}
        >
          {/* socket */}
          <span className="block mx-auto w-[7px] h-[5px] rounded-[1px] bg-[#8a9473]" />
          {/* bulb */}
          <span
            className={`bulb block w-[12px] h-[17px] rounded-[50%_50%_50%_50%/40%_40%_60%_60%]${b.blink ? ' blink' : ''}`}
            style={
              {
                background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.75), transparent 45%), ${b.color}`,
                '--c': b.color,
                '--d': `${b.duration}s`,
                '--delay': `${b.delay}s`,
              } as CSSProperties
            }
          />
        </span>
      ))}
    </div>
  );
}
