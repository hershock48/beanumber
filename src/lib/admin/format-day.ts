/**
 * Show a date in the admin as the day it names.
 *
 * Gift and sponsorship dates are stored as a bare day ("2026-12-17").
 * JavaScript reads that as midnight in London, which is still the 16th
 * in Michigan, so a browser showed every one a day early. Bare days are
 * printed as written; real timestamps are printed in Michigan time, so
 * the server and the browser always agree.
 */
export function formatDay(iso: string | null | undefined, opts: { year?: 'auto' | 'always' } = {}): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const bareDay = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.0+)?Z)?$/.test(iso);
  const timeZone = bareDay ? 'UTC' : 'America/Detroit';
  const year = d.toLocaleDateString('en-US', { year: 'numeric', timeZone });
  const thisYear = new Date().toLocaleDateString('en-US', { year: 'numeric', timeZone: 'America/Detroit' });
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: opts.year === 'always' || year !== thisYear ? 'numeric' : undefined,
    timeZone,
  });
}

/** Today's date in Michigan as YYYY-MM-DD. The server's own clock is on London time. */
export function todayInMichigan(now: Date = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });
}
