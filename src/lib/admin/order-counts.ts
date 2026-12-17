/**
 * Whose move an open order is (2026-12-17).
 *
 * The home card counted every order that hadn't shipped and told Kevin
 * to print packing slips. Orders print and ship at Printful now, so
 * most of them have nothing for him to pack. This sorts the open rows
 * by what they need, and writes the card's words.
 */

export interface OpenOrderRow {
  source: string | null;
  printfulStatus: string | null;
}

export interface OrderCounts {
  /** In-house tees Kevin packs himself. */
  toPack: number;
  /** Drafts sitting at Printful until he confirms them there. */
  toConfirm: number;
  /** Never reached Printful, failed there, or on hold. */
  stuck: number;
  /** Printful has them. Nothing to do. */
  making: number;
}

export function countOrders(rows: OpenOrderRow[]): OrderCounts {
  const counts: OrderCounts = { toPack: 0, toConfirm: 0, stuck: 0, making: 0 };
  for (const row of rows) {
    if (row.source !== 'printful') {
      counts.toPack++;
      continue;
    }
    switch (row.printfulStatus) {
      case 'canceled':
        break;
      case 'draft':
        counts.toConfirm++;
        break;
      case 'pending':
      case 'inprocess':
      case 'partial':
      case 'fulfilled':
        counts.making++;
        break;
      default:
        counts.stuck++;
    }
  }
  return counts;
}

const orders = (n: number) => `${n} order${n === 1 ? '' : 's'}`;

/** The card's headline and the lines under it, most urgent first. */
export function orderCardCopy(c: OrderCounts): {
  headline: string | null;
  lines: string[];
  needsYou: boolean;
} {
  const parts: Array<{ headline: string; detail: string }> = [];
  if (c.stuck) {
    parts.push({
      headline: `${orders(c.stuck)} stuck.`,
      detail: 'Open orders to see what went wrong and send again.',
    });
  }
  if (c.toPack) {
    parts.push({
      headline: `${orders(c.toPack)} to pack and ship.`,
      detail: 'Print the slips, then mark them shipped.',
    });
  }
  if (c.toConfirm) {
    parts.push({
      headline: `${orders(c.toConfirm)} to confirm in Printful.`,
      detail: 'Printful prints and ships once you confirm.',
    });
  }
  const needsYou = parts.length > 0;
  if (c.making) {
    parts.push({
      headline: `${orders(c.making)} being made at Printful.`,
      detail: 'Nothing for you to do.',
    });
  }
  if (parts.length === 0) return { headline: null, lines: [], needsYou };
  const [first, ...rest] = parts;
  return {
    headline: first.headline,
    lines: [first.detail, ...rest.map(p => `${p.headline} ${p.detail}`)],
    needsYou,
  };
}
