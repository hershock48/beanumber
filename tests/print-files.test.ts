import assert from 'node:assert/strict';
import {
  BACK_AREA,
  FRONT_AREAS,
  backPlacementSvg,
  backPlacementUrl,
  frontAreaFor,
  frontArtHeightIn,
  frontPlacementSvg,
  parseFrontDesign,
  frontPlacementUrl,
  numberLabel,
  parseFrontArea,
  PRINT_VERSION,
} from '../src/lib/printful/print-files';
import { BACK_ART } from '../src/lib/printful/print-art.generated';
import { PRODUCTS } from '../src/lib/products';

// Tee front areas follow Printful's size split: XS to M small, L and up large.
for (const size of ['XS', 'S', 'M']) assert.equal(frontAreaFor('tee', size).key, 'tee-sm', size);
for (const size of ['L', 'XL', '2XL', '3XL']) assert.equal(frontAreaFor('tee', size).key, 'tee-lg', size);
assert.equal(frontAreaFor('tee', 'XL').placement, 'front_large');
assert.equal(frontAreaFor('long-sleeve', 'S').key, 'ls');
assert.equal(frontAreaFor('hoodie', 'S').w, 11);
assert.equal(frontAreaFor('hoodie', 'XL').w, 13);
assert.equal(frontAreaFor('hoodie', '2XL').w, 14);

// The globe fits inside every front area.
for (const area of Object.values(FRONT_AREAS)) {
  assert.ok(area.globeTop + 8.8 <= area.h, `${area.key} globe fits vertically`);
  assert.ok(8.8 <= area.w, `${area.key} globe fits across`);
}

// Files are the whole print area at 300 DPI, so Printful maps them 1:1.
const tee = frontPlacementSvg('white', FRONT_AREAS['tee-sm']);
assert.match(tee, /width="3450" height="4140"/);
const back = backPlacementSvg(305, 'black');
assert.match(back, new RegExp(`width="${BACK_AREA.w * 300}" height="${BACK_AREA.h * 300}"`));
assert.match(back, /fill="#000000"/);
assert.doesNotMatch(back, /<text/); // everything is outlined; no fonts needed at render time

// Four digits, one path each, after the outlined art.
assert.equal(numberLabel(7), '0007');
assert.equal(numberLabel(305), '0305');
const flipped = (svg: string) => svg.split('scale(1 -1)').length - 1;
assert.equal(flipped(backPlacementSvg(7, 'white')) - flipped(BACK_ART.svg), 4);

// URLs carry what changes the file, and the version.
assert.match(frontPlacementUrl('white', FRONT_AREAS['tee-lg']), /\/print\/front\/globe\.png\?ink=white&area=tee-lg&v=/);
assert.match(backPlacementUrl(305, 'black'), new RegExp(`/print/back/305\\.png\\?ink=black&v=${PRINT_VERSION}$`));
assert.equal(parseFrontArea('tee-lg')?.w, 15);
assert.equal(parseFrontArea('nope'), null);
assert.equal(parseFrontArea('constructor'), null);

// The Christmas ornament: same globe, cap and loop on top, fits every area.
assert.equal(parseFrontDesign('ornament'), 'ornament');
assert.equal(parseFrontDesign('globe'), 'globe');
assert.equal(parseFrontDesign('snowman'), null);
assert.ok(Math.abs(frontArtHeightIn('globe') - 8.82) < 0.01);
assert.ok(Math.abs(frontArtHeightIn('ornament') - 10.48) < 0.01);
for (const area of Object.values(FRONT_AREAS)) {
  assert.doesNotThrow(() => frontPlacementSvg('white', area, 'ornament'), area.key);
}
// Globe file unchanged by the design parameter's default.
assert.equal(frontPlacementSvg('white', FRONT_AREAS['tee-lg']), frontPlacementSvg('white', FRONT_AREAS['tee-lg'], 'globe'));
assert.match(frontPlacementSvg('white', FRONT_AREAS.ls, 'ornament'), /ornament-ridges/);
assert.match(frontPlacementUrl('black', FRONT_AREAS['hoodie-xl'], 'ornament'), /\/print\/front\/ornament\.png\?ink=black&area=hoodie-xl&v=/);
// The seasonal pieces carry the ornament; tees stay on the globe.
for (const p of PRODUCTS) {
  if (p.garment === 'tee') assert.notEqual(p.frontDesign, 'ornament', p.id);
  else assert.equal(p.frontDesign, 'ornament', p.id);
}

console.log('print-files: ok');
