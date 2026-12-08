import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { homeTiles } from '../src/lib/home-tiles';
import { HOME_SPOTS } from '../src/lib/shop-funnel';
import { PRODUCTS } from '../src/lib/products';
import { SPONSOR_QUOTE } from '../src/lib/home-proof';

const tiles = homeTiles();
// Four shelves are open today, and each tile has what the page prints.
assert.deepEqual(tiles.map(t => t.label), ['Tees', 'Sweatshirts and long sleeves', 'Gifts', 'For kids']);
for (const t of tiles) {
  assert.ok(HOME_SPOTS[t.spot], `${t.spot} has a plain name for the admin readout`);
  assert.match(t.href, /^\/shirts#[a-z-]+$/);
  assert.ok(t.photo, `${t.label}: no photo`);
  assert.ok(fs.existsSync(path.join(__dirname, '../public', t.photo as string)), `${t.photo} missing`);
  assert.ok(Number.isFinite(t.from) && t.from > 0);
}
// "From" is the lowest price on the shelf, so the tee tile says the tee's price.
const tee = PRODUCTS.find(p => p.id === 'onyx');
assert.equal(tiles[0].from, tee?.price);
// No tile's price is below the cheapest thing for sale anywhere.
const cheapest = Math.min(...PRODUCTS.filter(p => p.available).map(p => p.price));
assert.ok(tiles.every(t => t.from >= cheapest));

// The Gold Edition is a tee, so it sits with the tees. Nothing on the warm
// shelf is a tee, and a tee never stands as that shelf's photo (Kevin, 2026-12-08).
assert.equal(PRODUCTS.find(p => p.id === 'gold')?.shelf, 'tees');
const colorwayTee = (p: (typeof PRODUCTS)[number]) => p.garment === 'tee' && !p.sleevePrint;
const warm = PRODUCTS.filter(
  p => p.available && p.fulfillment === 'printful' && !colorwayTee(p) && (p.shelf ?? 'drop') === 'drop',
);
assert.ok(warm.length > 0);
assert.deepEqual(warm.filter(p => p.garment === 'tee').map(p => p.id), []);
// The warm tile is the crewneck (on a woman) and the kids tile the youth
// crewneck (the youngest-looking child in a warm piece), not the hoodies,
// whose photos are a man and a teenager (Kevin, 2026-12-08).
assert.match(tiles[1].photo as string, /mockups\/crewneck-sand-front/);
assert.match(tiles[3].photo as string, /mockups\/youth-crewneck-/);

// A sponsor quote is real or absent, never a stand-in.
if (SPONSOR_QUOTE) {
  assert.ok(SPONSOR_QUOTE.text.trim().length > 10);
  assert.ok(SPONSOR_QUOTE.by.trim().length > 1);
  assert.doesNotMatch(SPONSOR_QUOTE.text + SPONSOR_QUOTE.by, /lorem|placeholder|todo|tbd|sentence they wrote/i);
}

console.log('home-tiles: ok');
