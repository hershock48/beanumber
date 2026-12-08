/**
 * Telling a Stripe retry from a real refusal when a fulfillment insert
 * hits a unique index.
 *
 * Two indexes can refuse the insert. One says "this checkout item
 * already has its row", which is a retry and safe to ignore. The other
 * says "this number is already on another Printful row", which means a
 * paid order has no row, and that must reach Kevin.
 */
export const SESSION_ITEM_INDEX = 'fulfillments_session_item_uniq_idx';

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && String((err as { code: unknown }).code) === '23505';
}

/** True only for the "this checkout item already has its row" refusal. */
export function isSessionRetryConflict(err: unknown): boolean {
  if (!isUniqueViolation(err)) return false;
  const e = err as { constraint_name?: unknown; constraint?: unknown; message?: unknown };
  const named = [e.constraint_name, e.constraint].find(v => typeof v === 'string' && v) as string | undefined;
  if (named) return named === SESSION_ITEM_INDEX;
  return typeof e.message === 'string' && e.message.includes(SESSION_ITEM_INDEX);
}
