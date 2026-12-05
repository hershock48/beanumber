/**
 * The first name we greet someone by in a personal email ("Hey Brenda,").
 * Pure, so tests can load it.
 *
 * Returns '' when the name on file isn't a name we should say back to
 * them: checkout's "Anonymous" box, placeholders, an email address, or
 * anything with digits. The caller then writes "Hey," and keeps looking
 * at their other rows for a real name.
 */
const NOT_A_NAME = new Set([
  'anonymous',
  'anon',
  'customer',
  'guest',
  'friend',
  'donor',
  'test',
  'unknown',
  'none',
  'na',
  'n/a',
  'null',
  'undefined',
  'mr',
  'mrs',
  'ms',
  'dr',
]);

export function greetingName(name: string | null | undefined): string {
  const first = (name || '').trim().split(/\s+/)[0] || '';
  if (!first) return '';
  if (/[\d@]/.test(first)) return '';
  if (NOT_A_NAME.has(first.toLowerCase().replace(/[.,]+$/, ''))) return '';
  // Initials ("L.H.") stay as typed, in capitals.
  if (first.includes('.')) return first.toUpperCase();
  // Market sales sometimes typed the whole name in caps or lowercase.
  if (first === first.toUpperCase() || first === first.toLowerCase()) {
    return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
  }
  return first;
}
