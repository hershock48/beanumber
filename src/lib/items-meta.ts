/**
 * The cart's items_json in Stripe metadata.
 *
 * Stripe caps each metadata value at 500 characters. A long cart of
 * multi-color pieces with picked numbers runs past that, so the JSON is
 * cut across `items_json`, `items_json_2`, `items_json_3`... and joined
 * back by every reader. A cart that fits keeps the single `items_json`
 * key, which is also all an older session has.
 *
 * Pure: safe anywhere.
 */

const KEY = 'items_json';
/** Stripe's per-value cap. */
export const METADATA_VALUE_MAX = 500;

/** The metadata keys for this JSON: `{ items_json }`, or split when it is long. */
export function itemsJsonMetadata(json: string): Record<string, string> {
  if (json.length <= METADATA_VALUE_MAX) return { [KEY]: json };
  const out: Record<string, string> = {};
  for (let i = 0, part = 1; i < json.length; i += METADATA_VALUE_MAX, part++) {
    out[part === 1 ? KEY : `${KEY}_${part}`] = json.slice(i, i + METADATA_VALUE_MAX);
  }
  return out;
}

/** The whole items_json string back from session metadata. '[]' when there is none. */
export function itemsJsonFromMetadata(metadata: Record<string, string> | null | undefined): string {
  if (!metadata?.[KEY]) return '[]';
  let json = metadata[KEY];
  for (let part = 2; metadata[`${KEY}_${part}`] != null; part++) json += metadata[`${KEY}_${part}`];
  return json;
}
