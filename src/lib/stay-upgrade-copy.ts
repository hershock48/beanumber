/**
 * What the order confirmation page says (/shirts/success), picked from
 * what is in the order.
 *
 * The page used to tell every buyer "Your shirt is being made" and
 * "I press each one by hand", including someone who bought a mug that
 * our print partner prints and ships. Only the hand-pressed tees are
 * Kevin's own "I"; everything printed to order says so, names the
 * piece, and points at where that piece carries its number.
 *
 * It never names a number or a kid. The number is found on the piece.
 *
 * No imports, so the page can use it without pulling in the catalog:
 * /api/shirts/order-status works out the OrderSummary on the server
 * (src/lib/stay-upgrade.ts) and the page turns it into words here.
 */

export interface OrderSummary {
  /** How many pieces are in the order. */
  count: number;
  /** How many different numbers they carry. Fewer when a sticker shares one. */
  numbers: number;
  /** What the pieces are called when they are all the same ("mug"), else null. */
  piece: string | null;
  /** Where the number is when it is the same place on every piece, else null. */
  where: string | null;
  /** hand: tees Kevin presses. printful: printed to order. mixed: both. unknown: we could not read the order. */
  made: 'hand' | 'printful' | 'mixed' | 'unknown';
  /** How many of the pieces Kevin presses by hand. */
  handCount: number;
}

/** When the order cannot be read: copy that claims nothing about who makes it. */
export const UNKNOWN_ORDER: OrderSummary = {
  count: 1,
  numbers: 1,
  piece: null,
  where: null,
  made: 'unknown',
  handCount: 0,
};

export interface ConfirmationCopy {
  headline: string;
  /** The paragraph under the headline. */
  lead: string;
  /** "What happens next", three steps. */
  steps: [string, string, string];
}

const CAMPUS = 'at the campus in Northern Uganda';

export function confirmationCopy(o: OrderSummary): ConfirmationCopy {
  const multi = o.count > 1;
  const headline = !multi
    ? `Your ${o.piece ?? 'order'} is being made.`
    : o.piece
    ? `Your ${o.piece}s are being made.`
    : 'Your order is being made.';

  if (o.made === 'hand') {
    return multi
      ? {
          headline,
          lead: `I press each one by hand and I’ll get them in the mail as soon as I can. When they arrive, open the bag and look at the back of each shirt. There’s a number pressed below the main design, and every number belongs to a real kid ${CAMPUS}. Neither of us knows which numbers you got. Enter each one at beanumber.org to meet them.`,
          steps: [
            'Your shirts are made to order. I press each one by hand and I’ll get them in the mail as soon as I can. A confirmation email is on its way to you now.',
            'You’ll get another email the day they ship, with tracking.',
            'When your shirts arrive, look at the back of each one. There’s a number pressed below the main design. Go to beanumber.org, enter each number, and meet the children wearing them with you.',
          ],
        }
      : {
          headline,
          lead: 'I press each one by hand and I’ll get it in the mail as soon as I can. When it arrives, open the bag, find the number pressed on the back of the shirt, and look it up at beanumber.org. Neither of us knows what number you got until you do.',
          steps: [
            'Your shirt is made to order. I press each one by hand and I’ll get it in the mail as soon as I can. A confirmation email is on its way to you now.',
            'You’ll get another email the day it ships, with tracking.',
            'When your shirt arrives, look at the back. There’s a number pressed below the main design. Go to beanumber.org, enter your number, and meet the child wearing it with you.',
          ],
        };
  }

  if (o.made === 'printful') {
    if (!multi) {
      const piece = o.piece ?? 'order';
      const where = o.where ?? 'on it';
      return {
        headline,
        lead: `It is printed to order by our print partner and ships straight to you. When it arrives, find the number ${where} and look it up at beanumber.org. That number belongs to a real kid ${CAMPUS}.`,
        steps: [
          `Your ${piece} is printed to order by our print partner and usually ships within about a week. A confirmation email is on its way to you now.`,
          'You’ll get another email the day it ships, with tracking.',
          `When your ${piece} arrives, find the number ${where}. Go to beanumber.org, enter your number, and meet the kid it belongs to.`,
        ],
      };
    }
    const oneNumber = o.numbers === 1;
    const sharing = o.numbers < o.count;
    return {
      headline,
      lead: oneNumber
        ? `Each piece is printed to order by our print partner and ships on its own. When they arrive, find the number on each one. They carry the same number, and that number belongs to a real kid ${CAMPUS}. Look it up at beanumber.org to meet them.`
        : `Each piece is printed to order by our print partner and ships on its own. When they arrive, find the number on each one. ${sharing ? 'A sticker carries the same number as the piece it came with' : 'Every piece has its own number'}, and every number belongs to a real kid ${CAMPUS}. Enter each one at beanumber.org to meet them.`,
      steps: [
        'Each piece is printed to order by our print partner and usually ships within about a week. A confirmation email is on its way to you now.',
        'Each piece ships on its own, so you’ll get a tracking email for each one.',
        oneNumber
          ? 'When they arrive, find the number on each one. It is the same number on every piece. Go to beanumber.org, enter it, and meet the kid it belongs to.'
          : 'When they arrive, find the number on each one. Go to beanumber.org, enter each number, and meet the kids they belong to.',
      ],
    };
  }

  if (o.made === 'mixed') {
    const shirts = o.handCount > 1 ? 'your shirts' : 'your shirt';
    return {
      headline,
      lead: `I press ${shirts} by hand. The rest is printed to order by our print partner, so your order comes in more than one package. When each piece arrives, find the number on it. Every number belongs to a real kid ${CAMPUS}. Enter each one at beanumber.org to meet them.`,
      steps: [
        `I press ${shirts} by hand, and the rest is printed to order by our print partner. A confirmation email is on its way to you now.`,
        'Your order comes in more than one package, and you’ll get a tracking email for each one.',
        'When each piece arrives, find the number on it. Go to beanumber.org, enter each number, and meet the kids they belong to.',
      ],
    };
  }

  return {
    headline,
    lead: `A confirmation email is on its way to you now. When your order arrives, find the number on it and look it up at beanumber.org. That number belongs to a real kid ${CAMPUS}.`,
    steps: [
      'Your order is being made now. A confirmation email is on its way to you.',
      'You’ll get another email when it ships, with tracking.',
      'When your order arrives, find the number on it. Go to beanumber.org, enter your number, and meet the kid it belongs to.',
    ],
  };
}

/** The grey line under the lead. */
export function supportLine(monthly: boolean): string {
  return monthly
    ? 'Your order and your sponsorship both support school, meals, and medical care at the campus. You started something real.'
    : `Your order supports school, meals, and medical care ${CAMPUS}. You started something real.`;
}

/** The hero line. Kevin, 2026-12-07: "the number", because the shop sells more than shirts now. */
export const MEET_AND_STAY = 'The number is how you meet them. $25 a month is how you stay.';

/**
 * The ask, for a paid order with no $25 a month on it. One button. It
 * names no number and no kid, and it promises nothing about the
 * shipping already paid.
 */
export const STAY_OFFER = {
  heading: 'Stay in their life.',
  body: 'Write to your kid and see their handwritten replies, plus photos, report cards and campus updates.',
  terms: '$25 a month, starting 30 days from now. Cancel anytime.',
  button: 'Yes, stay · $25/mo',
  failed: 'We could not open the checkout. Try again, or email kevin@beanumber.org.',
} as const;

/**
 * The "Your monthly sponsorship is active." block. `stayAdded` is the
 * buyer who said yes on this page after paying: their first $25 is 30
 * days out. `monthlyCount` is how many pieces carried the $25 a month
 * at checkout.
 */
export function monthlyActiveCopy(opts: { stayAdded: boolean; monthlyCount: number }): {
  label: string;
  heading: string;
  charge: string;
  page: string;
} {
  const n = Math.max(1, opts.monthlyCount);
  const cause = `school, meals, and medical care ${CAMPUS}`;
  return {
    label: opts.stayAdded ? 'You chose to stay' : 'You opted to keep sponsoring',
    heading: 'Your monthly sponsorship is active.',
    charge: opts.stayAdded
      ? `Your first $25 is charged 30 days from now, then each month after. It supports ${cause}.`
      : n > 1
      ? `$${25 * n} ($25 for each of ${n} kids) will be charged each month going forward, and it supports ${cause}.`
      : `Another $25 will be charged each month going forward, and it supports ${cause}.`,
    page: 'Once your order arrives and you’ve met your kid, every update, photo, and letter from the campus comes back to your kid’s page on the site. Your browser remembers you on this device, so there’s no password to keep track of.',
  };
}
