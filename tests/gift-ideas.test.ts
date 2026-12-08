import assert from 'node:assert/strict';
import { PRODUCTS, isPurchasable, isValidSelection, printfulVariantId } from '../src/lib/products';
import { MAX_CART_ITEMS, giftIdeas } from '../src/lib/gift-ideas';

// The catalog with every piece switched on, the way it is at launch.
const live = PRODUCTS.map(p => ({ ...p, available: true }));
const ids = (cart: string[], products = live) => giftIdeas(cart, products).map(p => p.id);

// Every gift, best earner first.
assert.deepEqual(ids(['hoodie']), ['ornament', 'mug', 'tote', 'sticker']);
// One already in the cart drops off the list.
assert.deepEqual(ids(['hoodie', 'mug']), ['ornament', 'tote', 'sticker']);
assert.deepEqual(ids(['ornament', 'mug', 'tote', 'sticker']), []);
// Nothing on an empty cart, and nothing once the cart is full.
assert.deepEqual(ids([]), []);
assert.deepEqual(ids(Array(MAX_CART_ITEMS).fill('hoodie')), []);
assert.equal(ids(Array(MAX_CART_ITEMS - 1).fill('hoodie')).length, 4);

// A gift that is switched off is never offered.
assert.deepEqual(ids(['hoodie'], live.map(p => (p.id === 'mug' ? { ...p, available: false } : p))), ['ornament', 'tote', 'sticker']);
// Only the gifts shelf: no clothes, no kids' pieces.
for (const p of giftIdeas(['hoodie'], live)) assert.equal(p.shelf, 'gifts', p.id);

// One tap adds it, so each needs exactly one size, and its first color must check out.
for (const p of giftIdeas(['hoodie'], live)) {
  assert.equal(p.sizes.length, 1, `${p.id} has more than one size`);
  assert.ok(p.colors[0], `${p.id} has no color`);
}
// What the strip adds is a real selection with a Printful variant
// behind it. Checked on the switched-on catalog, because while the
// gifts are hidden the real one offers nothing to check.
const offered = giftIdeas(['hoodie'], live);
assert.equal(offered.length, 4);
for (const p of offered) {
  assert.ok(isValidSelection(p.id, p.colors[0].name, p.sizes[0]), `${p.id} is not a valid selection`);
  assert.equal(typeof printfulVariantId(p, p.colors[0].name, p.sizes[0]), 'number', `${p.id} has no Printful variant`);
}
// And on the real catalog, nothing is offered that cannot be bought today.
for (const p of giftIdeas(['hoodie'])) assert.ok(isPurchasable(p.id, p.colors[0].name, p.sizes[0]), `${p.id} is not purchasable`);

console.log('gift-ideas: ok');
