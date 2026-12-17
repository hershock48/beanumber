import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PRODUCTS } from '../src/lib/products';
import { MAX_CART_ITEMS } from '../src/lib/gift-ideas';
import { cartFromCheckoutLink, catalogCsv, catalogId, catalogPicks, catalogRow, feedPhotos, pickFromCatalogId } from '../src/lib/social-catalog';

const picks = catalogPicks();
const rows = picks.map(catalogRow);
const photos = new Set(feedPhotos().map(p => p.file));
assert.ok(rows.length > 150);

// Every id is its own, has nothing the checkout link splits on, and reads back to the same piece.
assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
for (const [i, r] of rows.entries()) {
  assert.match(r.id, /^[a-z0-9_-]{1,100}$/);
  const back = pickFromCatalogId(r.id);
  assert.deepEqual([back?.product.id, back?.color.name, back?.size], [picks[i].product.id, picks[i].color.name, picks[i].size]);

  // What Meta will not take without.
  for (const f of ['title', 'description', 'link', 'image_link', 'google_product_category', 'size', 'color']) assert.ok(r[f], `${r.id} ${f}`);
  assert.equal(r.price, `${picks[i].product.price}.00 USD`);
  assert.ok(r.title.length <= 200);
  assert.doesNotMatch(r.description, /beanumber\.org|https?:/);
  assert.notEqual(r.item_group_id, r.id);
  for (const url of [r.image_link, ...r.additional_image_link.split(',')].filter(Boolean)) {
    const file = url.replace('https://www.beanumber.org/feeds/photos/', '');
    assert.ok(photos.has(file), url);
  }
}
for (const p of feedPhotos()) assert.ok(fs.existsSync(path.join(__dirname, '../public', p.source)), p.source);

// The ids are what Meta files history under. These must never change.
assert.equal(catalogId('onyx', 'Onyx', 'L'), 'onyx_onyx_l');
assert.equal(catalogId('hoodie', 'Forest Green', '2XL'), 'hoodie_forest-green_2xl');
assert.equal(catalogId('onyx', 'Onyx', 'Youth S'), 'onyx_onyx_youth-s');

// Each link opens the piece on the page, in the color and size shown.
const navy = rows.find(r => r.id === 'hoodie_navy_l')!;
assert.equal(navy.link, 'https://www.beanumber.org/shirts?item=hoodie_navy_l#hoodie');
assert.equal(navy.title, 'Be A Number Hoodie in Navy');
assert.equal(navy.age_group, 'adult');
assert.equal(rows.find(r => r.id === 'onyx_onyx_youth-s')!.age_group, 'kids');
assert.equal(rows.find(r => r.id.startsWith('mug_'))!.gender, '');
// Four colorways, one shirt.
assert.equal(new Set(rows.filter(r => /^(onyx|meadow|blossom|sky)_/.test(r.id)).map(r => r.item_group_id)).size, 1);

// A piece switched off leaves the list.
assert.equal(catalogPicks(PRODUCTS.map(p => ({ ...p, available: false }))).length, 0);

// The file: one header, one line per piece, and commas inside a field stay inside it.
const lines = catalogCsv().trimEnd().split('\n');
assert.equal(lines.length, rows.length + 1);
assert.ok(lines[0].startsWith('id,title,description,availability,condition,price,link,image_link'));
const fieldCount = (line: string) => line.replace(/"(?:[^"]|"")*"/g, '').split(',').length;
for (const l of lines) assert.equal(fieldCount(l), 16);

// The checkout link.
const two = cartFromCheckoutLink('hoodie_navy_l:2,mug_white_11-oz:1');
assert.deepEqual(two.picks.map(p => p.product.id), ['hoodie', 'hoodie', 'mug']);
assert.deepEqual([two.missing, two.trimmed], [false, false]);
const gone = cartFromCheckoutLink('hoodie_purple_l:1,hoodie_navy_l');
assert.deepEqual([gone.picks.length, gone.missing], [1, true]);
const many = cartFromCheckoutLink('hoodie_navy_l:999999999');
assert.deepEqual([many.picks.length, many.trimmed], [MAX_CART_ITEMS, true]);
for (const junk of [null, '', ',,', ':', 'hoodie_navy_l:-1', 'hoodie_navy_l:x', 'hoodie_navy_l:1.5', '%E0%A4%A', '__proto__:1']) {
  assert.equal(cartFromCheckoutLink(junk).picks.length, 0, String(junk));
}

console.log('social-catalog: ok');
