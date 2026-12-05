import assert from 'node:assert/strict';
import { METADATA_VALUE_MAX, itemsJsonFromMetadata, itemsJsonMetadata } from '../src/lib/items-meta';

// A short cart keeps the one key older sessions have.
const short = JSON.stringify([{ i: 0, s: 'onyx', z: 'L', m: 0 }]);
assert.deepEqual(itemsJsonMetadata(short), { items_json: short });
assert.equal(itemsJsonFromMetadata({ items_json: short }), short);

// The longest cart: ten multi-color pieces, every one with a picked number.
const long = JSON.stringify(
  Array.from({ length: 10 }, (_, i) => ({ i, s: 'long-sleeve', c: 'Forest Green', z: '2XL', m: 1, k: 10000 + i }))
);
assert.ok(long.length > METADATA_VALUE_MAX, `long cart is ${long.length} chars`);
const split = itemsJsonMetadata(long);
assert.ok(Object.keys(split).length >= 2);
for (const v of Object.values(split)) assert.ok(v.length <= METADATA_VALUE_MAX);
assert.ok('items_json' in split && 'items_json_2' in split);
// Joined back alongside the other metadata keys, in any order.
const meta = { order_type: 'cart', ...Object.fromEntries(Object.entries(split).reverse()), item_count: '10' };
assert.equal(itemsJsonFromMetadata(meta), long);
assert.equal(JSON.parse(itemsJsonFromMetadata(meta)).length, 10);

// Nothing there.
assert.equal(itemsJsonFromMetadata(null), '[]');
assert.equal(itemsJsonFromMetadata({}), '[]');

console.log('items-meta: ok');
