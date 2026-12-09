'use client';

/**
 * The number the next shirt gets, read live from /api/numbers/next.
 *
 * Used by the "Next shirt out" pill on /shirts and the "Next Number
 * out" line on the home page, so both show the same number. Null until
 * the number lock is on (the API returns null) or the first read lands.
 * `initial` is what the server knew when it built the page; a failed
 * read keeps the last number instead of blanking the line.
 */

import { useEffect, useState } from 'react';

export const numberLabel = (n: number) => `#${String(n).padStart(4, '0')}`;

export function useNextUp(initial: number | null = null, everyMs = 30_000): number | null {
  const [nextUp, setNextUp] = useState<number | null>(initial);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch('/api/numbers/next', { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then((d: { nextUp?: number | null } | null) => {
          if (!cancelled && d) setNextUp(d.nextUp ?? null);
        })
        .catch(() => {});
    load();
    const t = setInterval(load, everyMs);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [everyMs]);

  return nextUp;
}
