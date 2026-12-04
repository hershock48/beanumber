import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PRODUCTS } from '../src/lib/products';
import { MOCKUP_PANEL, MOCKUP_PANEL_LIGHT_GARMENT, mockupPanel, mockupPhoto } from '../src/lib/mockups';

// Hidden products whose Printful mockups are still owed. They must stay
// hidden until the photos land: the card would show the drawn preview.
const PHOTOS_OWED = new Set([
  'gold',
  'crewneck',
  'youth-hoodie',
  'youth-crewneck',
  'toddler-tee',
  'baby-one-piece',
  'ornament',
  'tote',
  'mug',
  'sticker',
]);
for (const id of PHOTOS_OWED) {
  assert.equal(PRODUCTS.find(p => p.id === id)?.available, false, `${id} has no photos yet, so it stays hidden`);
}

// Every color of every product has a front and back photo, and the file is there.
for (const p of PRODUCTS.filter(p => !PHOTOS_OWED.has(p.id))) {
  for (const c of p.colors) {
    for (const side of ['front', 'back'] as const) {
      const src = mockupPhoto(p.id, c.name, side);
      assert.ok(src, `${p.id} ${c.name} ${side}: no photo`);
      assert.ok(fs.existsSync(path.join(__dirname, '../public', src)), `${src} missing`);
    }
  }
}
assert.equal(mockupPhoto('hoodie', 'Purple', 'front'), null);
assert.equal(mockupPhoto('nope', null, 'front'), null);

// A white garment gets a grey panel; everything else sits on cream.
assert.equal(mockupPanel('#ffffff'), MOCKUP_PANEL_LIGHT_GARMENT);
assert.equal(mockupPanel('#080808'), MOCKUP_PANEL);
assert.equal(mockupPanel('#ccccce'), MOCKUP_PANEL); // Sport Grey crewneck reads fine on cream
assert.equal(mockupPanel('#9b969c'), MOCKUP_PANEL);
assert.equal(mockupPanel('not a color'), MOCKUP_PANEL);

console.log('mockups: ok');
