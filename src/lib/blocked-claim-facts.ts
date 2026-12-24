/**
 * What a "Needs you" email says about the two people who want one
 * number. Pure, so tests can pin it (no database import).
 *
 * Kevin, 2026-12-23: two holds were released and two strangers emailed
 * because the alert said "has the #98 shirt" about addresses a bot had
 * typed. The email now says what is on file and what that suggests.
 */
export interface PersonFacts {
  email: string;
  /** Shirts ordered under this email. */
  orders: number;
  /** One of those orders is this very number. */
  orderedThisNumber: boolean;
  /** Total given, in dollars. */
  given: number;
  /** Pays monthly now. */
  monthly: boolean;
}

const known = (p: PersonFacts) => p.orders > 0 || p.given > 0 || p.monthly;

export function describePerson(p: PersonFacts, n: number): string {
  const bits: string[] = [];
  if (p.orderedThisNumber) bits.push(`ordered #${n}`);
  else if (p.orders > 0) bits.push(`${p.orders} ${p.orders === 1 ? 'shirt order' : 'shirt orders'} on file`);
  if (p.monthly) bits.push('sponsors monthly');
  else if (p.given > 0) bits.push('has given before');
  return bits.length ? bits.join(', ') : 'no order and no gift on file';
}

/** One plain sentence on what to do. `holders` are the blocking holds. */
export function suggestBlockedClaim(claimant: PersonFacts, holders: PersonFacts[], n: number): string {
  if (holders.some(known)) {
    return claimant.orderedThisNumber && !holders.some(h => h.orderedThisNumber)
      ? `Both look real, and the order for #${n} is under ${claimant.email}. Ask them both what number is on their shirt before you release anything.`
      : `Don't release #${n}. The person holding it is a real buyer or donor.`;
  }
  if (known(claimant)) {
    return `The hold on #${n} has nothing behind it, and ${claimant.email} is a real buyer or donor. Releasing it looks right.`;
  }
  return `Neither one has an order or a gift on file. That is how a bot looks, and also how a shirt bought in cash or given as a present looks. Don't release anything until they send a photo of the shirt.`;
}
