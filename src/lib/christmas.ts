/**
 * Christmas at the campus: one fund, and this year every gift buys a
 * kid a set of clothes and a pair of shoes.
 *
 * 2026-12-03: Kevin moved the fund off the new classroom block (the
 * 2026-11-30 plan) because givers weren't taking to it. $30 buys one
 * kid a Christmas present: a set of clothes and a pair of shoes. Most
 * of the kids come from farming families who have to choose between
 * food and clothing, so new clothes and shoes are a real present.
 *
 * This makes every Christmas gift a RESTRICTED gift (funding_model.md):
 * it is designated for the kids' clothes and shoes, and the receipt
 * says so. The restriction is stated with its overflow rule up front:
 * anything raised beyond every kid's present goes where the campus
 * needs it most. Change that sentence only together with the receipt.
 *
 * Three gifts ($135) came in under the classroom wording before the
 * switch. Their receipts named the classroom; Kevin owes those three
 * givers a note (see the PR that made this change).
 *
 * Still pooled, still the same for every kid, and no per-number
 * amounts: gifts that follow numbers land unevenly and earmark money to
 * one child. The kid-page card says every kid at the school gets a
 * present, never that this gift goes to the kid on the page.
 *
 * Everything below is the single source of truth for the card on
 * /children/[N], /christmas, the checkout line item, the webhook note,
 * the receipt and the success page. Change it here and every surface
 * follows.
 */

export const CHRISTMAS = {
  year: 2026,

  // Flip to false to take the card down early. Also off automatically
  // after `closesOn`.
  enabled: true,

  // Last day gifts are taken: the end of the giving year (gifts count
  // for 2026 taxes). The fund goes to Simon after this.
  closesOn: '2026-12-31',

  // How many kids get a present. YDO's Q3 report had 90 learners after
  // Term III opened; Kevin set 100 on 2026-11-30 so the goal is an even
  // $3,000 and nobody new is left out.
  kidCount: 100,

  // One kid's present: a set of clothes and a pair of shoes.
  perKidCost: 30,

  // Every kid's present: $30 a kid for 100 kids.
  goal: 3000,

  // The buttons on the card: one, two, five and ten kids' presents.
  amounts: [30, 60, 150, 300] as const,

  // The "other amount" box, in whole dollars. The ceiling matches the
  // general donate form; anything bigger is a phone call.
  customMin: 5,
  customMax: 10000,

  // The restriction and its overflow rule, word for word on the card,
  // the checkout, the receipt and the success page.
  designation:
    'Every Christmas gift buys clothes and shoes for the kids at Hope Bridge, $30 a kid. If we raise more than every kid’s present costs, the rest goes where the campus needs it most.',
} as const;

export function christmasIsOpen(now: Date = new Date()): boolean {
  if (!CHRISTMAS.enabled) return false;
  // Close at the end of the day in Michigan; donors give from here.
  const closes = new Date(`${CHRISTMAS.closesOn}T23:59:59-05:00`);
  return now <= closes;
}

// "December 31", for the card and the success page.
export function christmasClosesLabel(): string {
  return new Date(`${CHRISTMAS.closesOn}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

// Where the fund stands, for the bar and the receipt: 'presents' until
// every kid is covered, then 'done' (more gifts go where the campus
// needs it most).
export type ChristmasPhase = 'presents' | 'done';

export function christmasProgress(raised: number) {
  const { goal, kidCount, perKidCost } = CHRISTMAS;
  const kidsCovered = Math.min(kidCount, Math.floor(raised / perKidCost));
  const phase: ChristmasPhase = raised < goal ? 'presents' : 'done';
  return { kidsCovered, phase };
}

// Whole kids' presents an amount covers. Zero for a custom gift under
// $30; callers word that as "a gift toward the kids' clothes and shoes".
export function kidsForAmount(amount: number): number {
  return Math.max(0, Math.floor(amount / CHRISTMAS.perKidCost));
}

// An amount the checkout will take: a button amount, or a whole-dollar
// custom amount inside the box's range.
export function isAllowedChristmasAmount(amount: number): boolean {
  if ((CHRISTMAS.amounts as readonly number[]).includes(amount)) return true;
  return (
    Number.isInteger(amount) &&
    amount >= CHRISTMAS.customMin &&
    amount <= CHRISTMAS.customMax
  );
}
