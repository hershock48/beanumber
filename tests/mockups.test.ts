import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PRODUCTS } from '../src/lib/products';
import { MOCKUP_PANEL, MOCKUP_PANEL_LIGHT_GARMENT, mockupDetail, mockupLabels, mockupPanel, mockupPhoto } from '../src/lib/mockups';

// Every color of every product has a front and back photo, and the file is there.
for (const p of PRODUCTS) {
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
assert.deepEqual(mockupLabels('hoodie'), ['Front', 'Back']);
assert.deepEqual(mockupLabels('mug'), ['Globe side', 'Number side']);
assert.deepEqual(mockupLabels('sticker'), ['Sticker', 'On a notebook']);

// The Gold Edition pieces show their sleeve line in a third photo; nothing else has one.
const DETAILS: Record<string, string> = {
  gold: '/shirts/mockups/gold-sleeve.webp',
  'gold-long-sleeve': '/shirts/mockups/gold-long-sleeve-sleeve.webp',
};
for (const p of PRODUCTS) {
  const detail = mockupDetail(p.id);
  // Every piece with a sleeve print has the photo, and only those.
  assert.equal(!!detail, !!p.sleevePrint, `${p.id} detail photo`);
  if (!detail) continue;
  assert.deepEqual(detail, { src: DETAILS[p.id], label: 'Left sleeve' });
  assert.ok(fs.existsSync(path.join(__dirname, '../public', detail.src)), `${detail.src} missing`);
}
assert.equal(mockupPhoto('gold-long-sleeve', 'Black', 'front'), '/shirts/mockups/gold-long-sleeve-front.webp');

// A white garment gets a grey panel; everything else sits on cream.
assert.equal(mockupPanel('#ffffff'), MOCKUP_PANEL_LIGHT_GARMENT);
assert.equal(mockupPanel('#080808'), MOCKUP_PANEL);
assert.equal(mockupPanel('#ccccce'), MOCKUP_PANEL); // Sport Grey crewneck reads fine on cream
assert.equal(mockupPanel('#9b969c'), MOCKUP_PANEL);
assert.equal(mockupPanel('not a color'), MOCKUP_PANEL);

console.log('mockups: ok');
