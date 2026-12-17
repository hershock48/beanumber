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

/**
 * True for a blank name or the word we store when we have none. Not the
 * same as greetingName returning '': "Mr. Smith" is a real name on file
 * that just has no first name to greet.
 */
export function isPlaceholderName(name: string | null | undefined): boolean {
  const n = (name || '').trim().toLowerCase();
  return !n || n === 'anonymous' || n === 'anonymous donor' || n === 'anon';
}

/** "Hey Kevin," or, with no name we can use, "Hey there,". */
export function heyName(name: string | null | undefined): string {
  return greetingName(name) || 'there';
}

/**
 * Who paid, from everything Stripe hands back, best source first: the
 * name typed on our own form, the cardholder name, then the name on the
 * shipping form. 'Anonymous' only when all of them are blank.
 *
 * Stripe can leave the cardholder name empty when the buyer types their
 * name once, on the shipping form. Until 2026-12-17 nothing read that
 * one, so Kevin's own order came in as Anonymous with his full name on
 * the label. `shipsToSomeoneElse` (a gift note, a sponsor's reorder)
 * leaves it out: there it is likely the recipient, not the buyer.
 */
export function resolveBuyerName(from: {
  typed?: string | null;
  cardholder?: string | null;
  shipping?: string | null;
  shipsToSomeoneElse?: boolean;
}): string {
  const found = [from.typed, from.cardholder, from.shipsToSomeoneElse ? null : from.shipping].find(
    n => !isPlaceholderName(n)
  );
  return found ? found.trim() : 'Anonymous';
}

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
