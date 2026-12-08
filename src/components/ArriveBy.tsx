'use client';

import { useSyncExternalStore } from 'react';
import { arriveBy } from '@/lib/arrive-by';

const never = () => () => {};

/**
 * The arrive-by line (src/lib/arrive-by.ts). It depends on today's
 * date, and the pages it sits on are built ahead of time, so it is
 * worked out in the browser: nothing in the page as built, the line
 * once it loads.
 */
export function ArriveBy({ className = '' }: { className?: string }) {
  const line = useSyncExternalStore(
    never,
    () => arriveBy(new Date())?.line ?? '',
    () => ''
  );
  if (!line) return null;
  return <p className={className}>{line}</p>;
}
