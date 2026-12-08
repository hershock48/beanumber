/**
 * Turn an expired shirt checkout back into cart lines, for the
 * "Finish my order" link in the abandoned-checkout email. Reads the
 * compact items_json the cart checkout writes into session metadata
 * ({ i, s, c?, z, m }) and drops anything the catalog no longer sells.
 */

import { getProduct, isPurchasable } from './products';

export interface RestoredItem {
  shirtId: string;
  shirtName: string;
  color: string;
  size: string;
  continueMonthly: boolean;
  price: number;
}

export function itemsFromCheckoutMetadata(itemsJson: string | null | undefined): RestoredItem[] {
  let raw: unknown;
  try {
    raw = JSON.parse(itemsJson || '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: RestoredItem[] = [];
  for (const entry of raw.slice(0, 10)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as { s?: unknown; c?: unknown; z?: unknown; m?: unknown };
    if (typeof e.s !== 'string' || typeof e.z !== 'string') continue;
    const product = getProduct(e.s);
    if (!product) continue;
    const color = typeof e.c === 'string' ? e.c : product.colors[0].name;
    if (!isPurchasable(product.id, color, e.z)) continue;
    out.push({
      shirtId: product.id,
      shirtName: product.name,
      color,
      size: e.z,
      continueMonthly: e.m === 1,
      price: product.price,
    });
  }
  return out;
}
