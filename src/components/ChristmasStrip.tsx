'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { CHRISTMAS, christmasClosesLabel, christmasIsOpen } from '@/lib/christmas';

const never = () => () => {};

/**
 * One line across the page that leads to /christmas, on the home page
 * and on /donate. Until 2026-12-17 neither linked to the fund, so only
 * people who followed a post or an email ever found it.
 *
 * The pages it sits on are built ahead of time, so the close date is
 * checked in the browser: the line is in the page as built, and gone
 * once the last day has passed (src/lib/christmas.ts).
 */
export function ChristmasStrip() {
  const open = useSyncExternalStore(never, christmasIsOpen, () => CHRISTMAS.enabled);
  if (!open) return null;
  return (
    <Link
      href="/christmas"
      className="group block bg-[#D4A843] hover:bg-[#c49a3a] text-[#0d0d0d] px-5 py-3 text-center text-sm sm:text-base leading-snug transition-colors"
    >
      ${CHRISTMAS.perKidCost} buys a kid new clothes and shoes for Christmas.{' '}
      <span className="font-bold whitespace-nowrap underline underline-offset-4">
        Give by {christmasClosesLabel()}
      </span>
    </Link>
  );
}
