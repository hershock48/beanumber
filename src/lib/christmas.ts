/**
 * Christmas at the campus: one fund, and this year it builds a
 * classroom.
 *
 * 2026-11-30: Simon told Kevin the best gift for the kids is a new
 * classroom block. Without it, some of the kids who graduated top
 * class have no room to keep learning next year. So the Christmas
 * fund changed from a school bag for every kid to one shared gift
 * every kid gets and uses: the classroom. $30 is one kid's share.
 *
 * This makes every Christmas gift a RESTRICTED gift (funding_model.md):
 * it is designated for the classroom block, and the receipt says so.
 * The restriction is stated with its overflow rule up front: anything
 * raised beyond what the classroom costs buys shoes and clothes for
 * the kids. Change that sentence only together with the receipt.
 *
 * Still pooled, still the same for every kid, and no per-number
 * amounts, for the reasons in the October version of this file: gifts
 * that follow numbers land unevenly and earmark money to one child.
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

  // Last day gifts are taken. A classroom has no shopping deadline, so
  // this is the end of the giving year (gifts count for 2026 taxes).
  closesOn: '2026-12-31',

  // How many kids' shares the classroom is counted in. YDO's Q3 report
  // had 90 learners after Term III opened; Kevin set 100 on 2026-11-30
  // to cover next year's enrollment and make the goal an even $3,000.
  kidCount: 100,

  // One kid's share of the classroom, in dollars.
  perKidCost: 30,

  // What the classroom costs: $30 a kid for 100 kids, Kevin's figure
  // on 2026-11-30. Replace with Simon's real number when it arrives and
  // the progress bar follows.
  goal: 3000,

  // Once the classroom is funded, every $30 buys one kid a pair of
  // shoes and a set of clothes (Kevin, 2026-11-30). The bar switches to
  // counting kids covered, up to kidCount.
  shoesPerKid: 30,

  // The buttons on the card: one, two, five and ten kids' shares.
  amounts: [30, 60, 150, 300] as const,

  // The "other amount" box, in whole dollars. The ceiling matches the
  // general donate form; anything bigger is a phone call.
  customMin: 5,
  customMax: 10000,

  // What we know about the classroom, one short line each, shown on
  // /christmas under "The classroom". Empty until Simon sends the
  // details (size, how many kids, when it opens); add lines here and
  // the section appears.
  classroomFacts: [] as readonly string[],

  // The restriction and its overflow rule, word for word on the card,
  // the checkout, the receipt and the success page.
  designation:
    'Every Christmas gift goes to the new classroom block at Hope Bridge. If we raise more than the classroom costs, the rest buys shoes and clothes for the kids.',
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

// Where the fund stands, for the bar and the receipt. 'classroom'
// until the goal is met, then 'shoes' (each $30 dresses one kid) until
// every kid is covered, then 'done'.
export type ChristmasPhase = 'classroom' | 'shoes' | 'done';

export function christmasProgress(raised: number) {
  const { goal, kidCount, perKidCost, shoesPerKid } = CHRISTMAS;
  const shares = Math.min(kidCount, Math.floor(raised / perKidCost));
  const overflow = Math.max(0, raised - goal);
  const kidsDressed = Math.min(kidCount, Math.floor(overflow / shoesPerKid));
  const phase: ChristmasPhase =
    raised < goal ? 'classroom' : kidsDressed < kidCount ? 'shoes' : 'done';
  return { shares, kidsDressed, phase, shoesGoal: kidCount * shoesPerKid };
}

// Whole kids' shares an amount covers. Zero for a custom gift under
// $30; callers word that as "a gift toward the classroom".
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
