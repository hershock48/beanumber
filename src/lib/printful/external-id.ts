/**
 * The order id we give Printful, and back.
 *
 * Printful's order external_id allows up to 32 characters: digits,
 * Latin letters, dashes and underscores. A fulfillment row id is a
 * 36-character uuid, so it goes over as its 32 hex digits without the
 * dashes, and comes back by putting them in again.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX32 = /^[0-9a-f]{32}$/i;

/** Row id to Printful external_id. */
export function toPrintfulExternalId(fulfillmentId: string): string {
  if (!UUID.test(fulfillmentId)) throw new Error(`Not a fulfillment id: ${fulfillmentId}`);
  return fulfillmentId.replace(/-/g, '').toLowerCase();
}

/** Printful external_id to row id. Also takes a full uuid. Null for anything else. */
export function fulfillmentIdFromExternal(externalId: string | null | undefined): string | null {
  const s = (externalId || '').trim();
  if (UUID.test(s)) return s.toLowerCase();
  if (!HEX32.test(s)) return null;
  const h = s.toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
