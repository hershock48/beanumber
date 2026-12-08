'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { arriveBy, GIFT_CARD_PATH } from '@/lib/arrive-by';

const never = () => () => {};

/** Which message shows right now: 'in', 'late' or '' for none (src/lib/arrive-by.ts). */
function stage(): string {
  const a = arriveBy(new Date());
  if (!a) return '';
  return a.inTime ? 'in' : 'late';
}

/**
 * The arrive-by line (src/lib/arrive-by.ts). It depends on today's
 * date, and the pages it sits on are built ahead of time, so it is
 * worked out in the browser: nothing in the page as built, the line
 * once it loads.
 *
 * After the cut-off it ends with a link to the printable gift card.
 */
export function ArriveBy({ className = '' }: { className?: string }) {
  // A short word, not the message itself, so the value compares equal
  // between renders. Empty on the server and on the first pass.
  const which = useSyncExternalStore(never, stage, () => '');
  if (!which) return null;
  const a = arriveBy(new Date());
  if (!a) return null;
  return (
    <p className={className}>
      {a.line}
      {a.cardLink && (
        <>
          {' '}
          <Link href={GIFT_CARD_PATH} className="font-semibold underline underline-offset-2">
            {a.cardLink}
          </Link>
        </>
      )}
    </p>
  );
}
