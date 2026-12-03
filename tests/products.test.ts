import assert from 'node:assert/strict';
import { PRODUCTS, isPurchasable, isValidSelection } from '../src/lib/products';

// Every hidden product is refused at checkout but still a valid selection
// (the admin test order needs that); every available one can be bought.
for (const p of PRODUCTS) {
  const color = p.colors[0].name;
  const size = p.sizes[0];
  assert.equal(isValidSelection(p.id, color, size), true, p.id);
  assert.equal(isPurchasable(p.id, color, size), p.available, p.id);
}
assert.equal(isPurchasable('nope', 'Black', 'M'), false);

console.log('products: ok');
