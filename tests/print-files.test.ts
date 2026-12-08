import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fulfillmentIdFromExternal, toPrintfulExternalId } from '../src/lib/printful/external-id';
import {
  BACK_AREA,
  BACK_AREAS,
  BACK_ART_HEIGHT_IN,
  FRONT_AREAS,
  backAreaFor,
  parseBackArea,
  backPlacementSvg,
  backPlacementUrl,
  frontAreaFor,
  frontArtHeightIn,
  frontPlacementSvg,
  parseFrontDesign,
  frontPlacementUrl,
  numberLabel,
  parseFrontArea,
  parseInk,
  parseSleevePrint,
  placementFiles,
  PRINT_VERSION,
  SLEEVE_AREAS,
  SLEEVE_PLACEMENT,
  parseSleeveArea,
  sleeveAreaFor,
  sleevePlacementSvg,
  sleevePlacementUrl,
} from '../src/lib/printful/print-files';
import { BACK_ART } from '../src/lib/printful/print-art.generated';
import { SLEEVE_ART } from '../src/lib/printful/sleeve-art.generated';
import { PRODUCTS } from '../src/lib/products';

// Tees (Gildan 5000): one 12 x 16 area for every adult size and youth L/XL;
// youth XS to M (5000B) print on 10 x 12 at 80%.
for (const size of ['S', 'M', 'L', 'XL', '2XL', 'Youth L', 'Youth XL']) {
  assert.equal(frontAreaFor('tee', size).key, 'tee', size);
  assert.equal(backAreaFor('tee', size).key, 'std', size);
}
for (const size of ['Youth XS', 'Youth S', 'Youth M']) {
  assert.equal(frontAreaFor('tee', size).key, 'youth-sm', size);
  assert.equal(backAreaFor('tee', size).key, 'youth-sm', size);
}
assert.equal(frontAreaFor('tee', 'XL').placement, 'front');
assert.equal(backAreaFor('hoodie', 'S').key, 'std');
assert.equal(frontAreaFor('long-sleeve', 'S').key, 'ls');
assert.equal(frontAreaFor('hoodie', 'S').w, 11);
assert.equal(frontAreaFor('hoodie', 'XL').w, 13);
assert.equal(frontAreaFor('hoodie', '2XL').w, 14);

// The globe fits inside every front area.
for (const area of Object.values(FRONT_AREAS)) {
  assert.ok(area.globeTop + frontArtHeightIn('globe', area.scale) <= area.h, `${area.key} globe fits vertically`);
  assert.ok(8.8 * area.scale <= area.w, `${area.key} globe fits across`);
}
// The back art fits every back area.
for (const area of Object.values(BACK_AREAS)) {
  assert.ok((area.top ?? 3.6205 * area.scale) + BACK_ART_HEIGHT_IN * area.scale <= area.h, `${area.key} back fits vertically`);
  assert.ok(9.5 * area.scale <= area.w, `${area.key} back fits across`);
  assert.doesNotThrow(() => backPlacementSvg(450, 'white', area), area.key);
}
assert.ok(Math.abs(BACK_ART_HEIGHT_IN - 10.33) < 0.01);

// Files are the whole print area at 300 DPI, so Printful maps them 1:1.
const tee = frontPlacementSvg('white', FRONT_AREAS.tee);
assert.match(tee, /width="3600" height="4800"/);
assert.match(frontPlacementSvg('white', FRONT_AREAS['youth-sm']), /width="3000" height="3600"/);
const youthBack = backPlacementSvg(305, 'white', BACK_AREAS['youth-sm']);
assert.match(youthBack, /width="3000" height="3600"/);
assert.match(youthBack, /translate\(1\.2 2\.8964\) scale\(0\.8\)/);
// The adult back file is the same with or without the area argument.
assert.equal(backPlacementSvg(305, 'white'), backPlacementSvg(305, 'white', BACK_AREAS.std));
assert.doesNotMatch(backPlacementSvg(305, 'white'), / scale\(0\.8\)/);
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
assert.match(frontPlacementUrl('white', FRONT_AREAS.tee), /\/print\/front\/globe\.png\?ink=white&area=tee&v=/);
assert.match(backPlacementUrl(305, 'black'), new RegExp(`/print/back/305\\.png\\?ink=black&v=${PRINT_VERSION}$`));
assert.match(backPlacementUrl(305, 'black', BACK_AREAS['youth-sm']), new RegExp(`/print/back/305\\.png\\?ink=black&area=youth-sm&v=${PRINT_VERSION}$`));
assert.equal(parseBackArea(null), BACK_AREAS.std);
assert.equal(parseBackArea('youth-sm')?.w, 10);
assert.equal(parseBackArea('constructor'), null);
assert.equal(parseFrontArea('tee')?.w, 12);
assert.equal(parseFrontArea('tee-lg'), null);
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
assert.equal(frontPlacementSvg('white', FRONT_AREAS.tee), frontPlacementSvg('white', FRONT_AREAS.tee, 'globe'));
assert.match(frontPlacementSvg('white', FRONT_AREAS.ls, 'ornament'), /ornament-ridges/);
assert.match(frontPlacementUrl('black', FRONT_AREAS['hoodie-xl'], 'ornament'), /\/print\/front\/ornament\.png\?ink=black&area=hoodie-xl&v=/);
// The seasonal pieces (sweatshirts and the long sleeve, adult and
// youth) carry the ornament; tees, the little ones and the gifts stay
// on the globe. So does the Gold Edition long sleeve: it is the Gold
// Edition tee's design, not a seasonal piece.
const SEASONAL = new Set(['long-sleeve', 'hoodie', 'crewneck', 'youth-hoodie', 'youth-crewneck']);
for (const p of PRODUCTS) {
  if (SEASONAL.has(p.garment) && p.id !== 'gold-long-sleeve') assert.equal(p.frontDesign, 'ornament', p.id);
  else assert.notEqual(p.frontDesign, 'ornament', p.id);
}

// ── Gold Edition: gold ink and the left-sleeve tagline.
assert.equal(parseInk('gold'), 'gold');
assert.equal(parseInk('purple'), 'white');
assert.match(backPlacementSvg(305, 'gold'), /fill="#D4A843"/);
assert.match(frontPlacementSvg('gold', FRONT_AREAS.tee), /fill="#D4A843"/);
assert.equal(parseSleevePrint('tagline'), 'tagline');
assert.equal(parseSleevePrint('constructor'), null);
const sleeve = sleevePlacementSvg('gold');
assert.match(sleeve, /width="1200" height="1050"/); // 4 x 3.5in at 300 DPI
assert.match(sleeve, /fill="#D4A843"/);
assert.equal(SLEEVE_ART.text, 'Every Number has a name.');
// resvg silently drops a shape scaled under about 0.0003: keep every
// scale in the sleeve art well above that (the art is in 1/100in units).
for (const m of SLEEVE_ART.svg.matchAll(/scale\(([\d.]+)\)/g)) assert.ok(Number(m[1]) > 0.001, `scale ${m[1]}`);
assert.ok(SLEEVE_ART.inkIn.left >= 0 && SLEEVE_ART.inkIn.left + SLEEVE_ART.inkIn.w <= SLEEVE_ART.areaIn.w);
assert.ok(SLEEVE_ART.inkIn.bottom < SLEEVE_ART.areaIn.h);
assert.match(sleevePlacementUrl('gold'), new RegExp(`/print/sleeve/tagline\\.png\\?ink=gold&v=${PRINT_VERSION}$`));
assert.equal(SLEEVE_PLACEMENT, 'sleeve_left');
const gold = PRODUCTS.find(p => p.id === 'gold');
assert.ok(gold, 'Gold Edition exists');
assert.equal(gold.garment, 'tee');
assert.equal(gold.fulfillment, 'printful');
assert.equal(gold.sleevePrint, 'tagline');
assert.equal(gold.available, true); // on sale (Kevin, 2026-12-07)
for (const c of gold.colors) {
  assert.equal(c.ink, 'gold');
  for (const z of gold.sizes) assert.equal(typeof c.printfulVariants?.[z], 'number', z);
}
// ── Crewneck: S prints on 11.5 x 15.3in, M and up on 12 x 16in.
assert.equal(backAreaFor('crewneck', 'S').key, 'crew-s');
assert.equal(backAreaFor('crewneck', 'M'), BACK_AREAS.std);
assert.equal(backAreaFor('crewneck', '2XL'), BACK_AREAS.std);
assert.equal(frontAreaFor('crewneck', 'S').key, 'crew-s');
assert.equal(frontAreaFor('crewneck', 'XL').key, 'crew');
assert.doesNotThrow(() => backPlacementSvg(318, 'white', BACK_AREAS['crew-s']));
assert.match(backPlacementSvg(318, 'white', BACK_AREAS['crew-s']), /width="3450" height="4590"/);
assert.match(backPlacementUrl(318, 'white', BACK_AREAS['crew-s']), /\/print\/back\/318\.png\?ink=white&area=crew-s&v=/);
assert.equal(parseBackArea('crew-s')?.h, 15.3);
const crew = PRODUCTS.find(p => p.id === 'crewneck');
assert.ok(crew, 'crewneck exists');
assert.equal(crew.available, true); // on sale (Kevin, 2026-12-07)
assert.equal(crew.fulfillment, 'printful');
for (const c of crew.colors) for (const z of crew.sizes) assert.equal(typeof c.printfulVariants?.[z], 'number', `${c.name} ${z}`);

// Only the Gold Edition pieces carry a sleeve print.
for (const p of PRODUCTS) if (p.id !== 'gold' && p.id !== 'gold-long-sleeve') assert.equal(p.sleevePrint, undefined, p.id);

// ── Gold Edition long sleeve: the tee's design on the Gildan 2400.
const goldLs = PRODUCTS.find(p => p.id === 'gold-long-sleeve');
assert.ok(goldLs, 'Gold Edition long sleeve exists');
assert.equal(goldLs.garment, 'long-sleeve');
assert.equal(goldLs.fulfillment, 'printful');
assert.equal(goldLs.printfulProductId, 57);
assert.equal(goldLs.sleevePrint, 'tagline');
assert.equal(goldLs.frontDesign, undefined); // the plain globe, like the tee
assert.equal(goldLs.available, true); // on sale (Kevin, 2026-12-07)
assert.deepEqual(goldLs.colors.map(c => c.name), ['Black']);
for (const c of goldLs.colors) {
  assert.equal(c.ink, 'gold');
  for (const z of goldLs.sizes) assert.equal(typeof c.printfulVariants?.[z], 'number', z);
}
// Its three files: front, back, and the sleeve on the long sleeve's own area.
const goldLsFiles = placementFiles(goldLs, 'gold', 'L', 412);
assert.deepEqual(goldLsFiles.map(f => f.type), ['default', 'back', 'sleeve_left']);
assert.match(goldLsFiles[0].url, /\/print\/front\/globe\.png\?ink=gold&area=ls&v=/);
assert.match(goldLsFiles[1].url, /\/print\/back\/412\.png\?ink=gold&v=/);
assert.match(goldLsFiles[2].url, /\/print\/sleeve\/tagline\.png\?ink=gold&area=ls&v=/);
// The tee's sleeve URL and file are what they were.
const goldTeeFiles = placementFiles(gold, 'gold', 'L', 412);
assert.deepEqual(goldTeeFiles.map(f => f.type), ['default', 'back', 'sleeve_left']);
assert.match(goldTeeFiles[2].url, /\/print\/sleeve\/tagline\.png\?ink=gold&v=/);
assert.equal(sleevePlacementSvg('gold', SLEEVE_AREAS.tee), sleeve);
// The tee's file, pinned: this is the hash of the SVG from before the
// long sleeve area existed (checked against commit bdf75b3). A change
// here changes what prints on the Gold Edition tee's sleeve.
assert.equal(createHash('sha256').update(sleeve).digest('hex'), '8986797e21fc3ffcf5738644ade93e7a8eb3050fbc16ae7a239bc483184ec8fb');
// The plain long sleeve still has no sleeve file.
assert.deepEqual(placementFiles(PRODUCTS.find(p => p.id === 'long-sleeve')!, 'white', 'L', 412).map(f => f.type), ['default', 'back']);

// The long sleeve's sleeve area: 3 x 12in at 300 DPI, the ink inside it with room each side.
assert.equal(sleeveAreaFor('tee'), SLEEVE_AREAS.tee);
assert.equal(sleeveAreaFor('long-sleeve'), SLEEVE_AREAS.ls);
assert.equal(sleeveAreaFor('hoodie'), null);
assert.equal(parseSleeveArea(null), SLEEVE_AREAS.tee);
assert.equal(parseSleeveArea('ls'), SLEEVE_AREAS.ls);
assert.equal(parseSleeveArea('constructor'), null);
const lsSleeve = sleevePlacementSvg('gold', SLEEVE_AREAS.ls);
assert.match(lsSleeve, /width="900" height="3600"/);
assert.match(lsSleeve, /fill="#D4A843"/);
assert.ok(SLEEVE_AREAS.ls.inkW <= SLEEVE_AREAS.ls.w - 0.4, 'tagline clears the 3in width');
for (const m of lsSleeve.matchAll(/scale\(([\d.]+)\)/g)) assert.ok(Number(m[1]) > 0.0003, `scale ${m[1]}`);

console.log('print-files: ok');

// Printful's external_id: 32 characters at most, letters, digits, dashes, underscores.
{
  const id = '3f2b9c1e-8a4d-4e6f-9b0a-1c2d3e4f5a6b';
  const ext = toPrintfulExternalId(id);
  assert.equal(ext.length, 32);
  assert.match(ext, /^[0-9A-Za-z_-]{1,32}$/);
  assert.equal(fulfillmentIdFromExternal(ext), id);
  assert.equal(fulfillmentIdFromExternal(id), id);
  assert.equal(fulfillmentIdFromExternal('988123'), null);
  assert.equal(fulfillmentIdFromExternal(null), null);
  assert.throws(() => toPrintfulExternalId('not-a-uuid'));
}
