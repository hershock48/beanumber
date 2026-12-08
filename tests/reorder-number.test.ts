import assert from 'node:assert/strict';
import { reorderNumber } from '../src/lib/reorder-number';
import { SESSION_ITEM_INDEX, isSessionRetryConflict, isUniqueViolation } from '../src/lib/fulfillment-conflict';

// The number a reorder prints is the number the sponsor holds.
// A holder of #230 is tied to a kid whose own number is in the first run.
assert.deepEqual(reorderNumber({ claimed: 230, childNumber: 17 }), { ok: true, number: 230 });
assert.deepEqual(reorderNumber({ claimed: 230, childNumber: 17, shown: 230 }), { ok: true, number: 230 });
// Rows from before claims were recorded fall back to the kid's number.
assert.deepEqual(reorderNumber({ claimed: null, childNumber: 17, shown: 17 }), { ok: true, number: 17 });
assert.deepEqual(reorderNumber({ claimed: undefined, childNumber: 17 }), { ok: true, number: 17 });
// The card showed a number the buyer does not hold: stop before charging.
assert.deepEqual(reorderNumber({ claimed: 230, childNumber: 17, shown: 17 }), { ok: false, reason: 'mismatch', held: 230 });
assert.deepEqual(reorderNumber({ claimed: null, childNumber: 17, shown: 18 }), { ok: false, reason: 'mismatch', held: 17 });
// No number anywhere, or a nonsense one: never guess.
assert.deepEqual(reorderNumber({ claimed: null, childNumber: null }), { ok: false, reason: 'none' });
assert.deepEqual(reorderNumber({ claimed: 0, childNumber: -3 }), { ok: false, reason: 'none' });
assert.deepEqual(reorderNumber({ claimed: 2.5, childNumber: null }), { ok: false, reason: 'none' });
// A bad claimed value does not hide a good kid number.
assert.deepEqual(reorderNumber({ claimed: 0, childNumber: 17 }), { ok: true, number: 17 });

// Only the "this checkout item already has its row" refusal is a retry.
const pg = (constraint_name: string | undefined, message = '') => Object.assign(new Error(message), { code: '23505', constraint_name });
assert.equal(isSessionRetryConflict(pg(SESSION_ITEM_INDEX)), true);
assert.equal(isSessionRetryConflict(pg('fulfillments_printful_number_uq')), false);
assert.equal(isSessionRetryConflict(pg(undefined, `duplicate key value violates unique constraint "${SESSION_ITEM_INDEX}"`)), true);
assert.equal(isSessionRetryConflict(pg(undefined, 'duplicate key value violates unique constraint "fulfillments_printful_number_uq"')), false);
// With no name at all, it is not assumed to be a retry: the alert fires.
assert.equal(isSessionRetryConflict(pg(undefined)), false);
assert.equal(isSessionRetryConflict(Object.assign(new Error('x'), { code: '23503', constraint_name: SESSION_ITEM_INDEX })), false);
assert.equal(isSessionRetryConflict(new Error('boom')), false);
assert.equal(isSessionRetryConflict(null), false);
assert.equal(isUniqueViolation(pg('fulfillments_printful_number_uq')), true);
assert.equal(isUniqueViolation(new Error('boom')), false);

console.log('reorder-number: ok');
