/**
 * Generates src/lib/printful/print-art.generated.ts: the back screen art
 * (CHANGE THE WORLD, the logo, ORDER #), the ten number digits and the
 * globe, all as outlined SVG paths, laid out to match Kevin's hand-printed
 * shirt (measured from his photos on 2026-12-03, see the measurements below).
 *
 * The shirt uses Berlin Sans FB Demi (headline), Tw Cen MT (ORDER and the
 * number) and Arial Bold (logo letters and the #). Those fonts ship with
 * Windows and are not bundled in the repo; this script reads them from
 * C:/Windows/Fonts once and writes glyph outlines, so the live renderer
 * needs no font files at all.
 *
 * Run on a Windows machine with those fonts installed:
 *   set NODE_PATH=<a node_modules that has @pdf-lib/fontkit and @resvg/resvg-js>
 *   node scripts/print-art/build-print-art.cjs
 * Then bump PRINT_VERSION in src/lib/printful/print-files.ts.
 */
const fs = require('fs');
const path = require('path');
const fontkit = require('@pdf-lib/fontkit');
const { Resvg } = require('@resvg/resvg-js');

const FONTS = 'C:/Windows/Fonts/';
const load = f => fontkit.create(fs.readFileSync(FONTS + f));
const BERLIN = load('BRLNSDB.TTF');
const TWCEN = load('TCM_____.TTF');
const ARIALBD = load('arialbd.ttf');
const ROOT = path.join(__dirname, '..', '..');

// ── Measurements from the photos, in logo units (L = side of the square logo).
// Horizontal distances were divided by the logo's width in the photo (575px)
// and vertical ones by its height (600px), which cancels the camera stretch.
const M = {
  ctwW: 941 / 575, ctwCap: 55 / 600, // CHANGE THE WORLD width and cap height
  logoTop: 203 / 600, // logo top, below the top of CHANGE THE WORLD
  orderTop: 872 / 600, orderCap: 47 / 600, orderW: 404 / 575, // ORDER #
  numGap: 41 / 600, numH: 108 / 600, numW0305: 361 / 575, // the number, from the package photo
};
const ART_WIDTH_IN = 9.5; // CHANGE THE WORLD width on the shirt (size M chest = 20in)
const L = ART_WIDTH_IN / M.ctwW; // logo side, inches

const r = (n, p = 4) => Number(n.toFixed(p));

/** Lay a string out in one font. Returns glyph placements in font units, baseline at y=0. */
function layout(font, text) {
  const run = font.layout(text);
  let x = 0;
  return run.glyphs.map((g, i) => {
    const placed = { glyph: g, x };
    x += run.positions[i].xAdvance;
    return placed;
  });
}

/** Ink box of placed glyphs (y down), with an extra per-glyph spacing ls added after each glyph. */
function inkBox(placed, ls, scaleOf = () => 1) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  placed.forEach((p, i) => {
    const b = p.glyph.bbox;
    if (b.maxX <= b.minX) return; // space
    const s = scaleOf(p);
    const x = p.x + i * ls;
    minX = Math.min(minX, x + b.minX * s);
    maxX = Math.max(maxX, x + b.maxX * s);
    minY = Math.min(minY, -b.maxY * s);
    maxY = Math.max(maxY, -b.minY * s);
  });
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}

/** Letter spacing (font units) that makes the ink width equal ratio * cap. Width is linear in ls. */
function fitSpacing(placed, cap, ratio, scaleOf) {
  const w0 = inkBox(placed, 0, scaleOf).w;
  const w1 = inkBox(placed, 1, scaleOf).w;
  return (ratio * cap - w0) / (w1 - w0);
}

const capHeight = (font, ch) => {
  const b = font.layout(ch).glyphs[0].bbox;
  return b.maxY - b.minY;
};

/** SVG group for placed glyphs: font units, y flipped so the baseline is y=0 and y grows down. */
function glyphGroup(placed, ls, scaleOf = () => 1) {
  return placed
    .map((p, i) => {
      const d = p.glyph.path.toSVG();
      if (!d) return '';
      const s = scaleOf(p);
      return `<path transform="translate(${r(p.x + i * ls, 2)} 0) scale(${r(s, 6)} ${r(-s, 6)})" d="${d}"/>`;
    })
    .join('');
}

/**
 * Place a text block so its ink box lands at (leftIn, topIn) in inches, scaled
 * so that `cap` font units = capIn inches.
 */
function placeText(placed, ls, cap, capIn, scaleOf, { centerIn, topIn }) {
  const k = capIn / cap; // inches per font unit
  const box = inkBox(placed, ls, scaleOf);
  const x = centerIn - (box.w * k) / 2 - box.minX * k;
  const y = topIn - box.minY * k;
  return {
    svg: `<g transform="translate(${r(x)} ${r(y)}) scale(${r(k, 8)})">${glyphGroup(placed, ls, scaleOf)}</g>`,
    box: { left: centerIn - (box.w * k) / 2, top: topIn, w: box.w * k, h: box.h * k },
  };
}

// ── CHANGE THE WORLD ────────────────────────────────────────────
const capB = capHeight(BERLIN, 'H');
const ctwPlaced = layout(BERLIN, 'CHANGE THE WORLD');
const lsCtw = fitSpacing(ctwPlaced, capB, M.ctwW / M.ctwCap);
const ctw = placeText(ctwPlaced, lsCtw, capB, M.ctwCap * L, undefined, { centerIn: ART_WIDTH_IN / 2, topIn: 0 });

// ── Logo: shapes from the repo's solid logo, letters set like the real print
// (Arial Bold, cap height 5.8 grid units, caps 2.4 to 8.2 units below each cell top).
const solid = fs.readFileSync(path.join(ROOT, 'public/shirt-designs/back-solid-clean.svg'), 'utf8');
const shapes = /<g transform="[^"]*">([\s\S]*?)<\/g>/.exec(solid)[1]
  .replace(/<text[\s\S]*?<\/text>/g, '')
  .replace(/\s*fill="#000000"/g, '')
  .replace(/\s+/g, ' ')
  .trim();
const LETTER_SIZE = 8.1; // grid units (em)
const letters = [['B', 8, 0], ['E', 46, 0], ['A', 84, 0], ['N', 8, 38], ['U', 46, 38], ['M', 84, 38], ['B', 8, 76], ['E', 46, 76], ['R', 84, 76]]
  .map(([ch, cx, top]) => {
    const g = ARIALBD.layout(ch).glyphs[0];
    const k = LETTER_SIZE / ARIALBD.unitsPerEm;
    const x = cx - (g.advanceWidth * k) / 2; // text-anchor: middle uses the advance width
    const y = top + 8.2; // baseline
    return `<path transform="translate(${r(x)} ${r(y)}) scale(${r(k, 8)} ${r(-k, 8)})" d="${g.path.toSVG()}"/>`;
  })
  .join('');
const logoX = (ART_WIDTH_IN - L) / 2;
const logoY = M.logoTop * L;
const logo = `<g transform="translate(${r(logoX)} ${r(logoY)}) scale(${r(L / 92, 8)})">${shapes}${letters}</g>`;

// ── ORDER # : Tw Cen MT capitals, Arial Bold # sized to the capitals (48/47 of the cap height).
const capT = capHeight(TWCEN, 'H');
const hashGlyph = ARIALBD.layout('#').glyphs[0];
const hashScale = ((capT * 48) / 47) / (hashGlyph.bbox.maxY - hashGlyph.bbox.minY) * (TWCEN.unitsPerEm / TWCEN.unitsPerEm);
const orderPlaced = layout(TWCEN, 'ORDER ');
const lastX = orderPlaced.length
  ? orderPlaced[orderPlaced.length - 1].x + TWCEN.layout(' ').positions[0].xAdvance
  : 0;
orderPlaced.push({ glyph: hashGlyph, x: lastX, hash: true });
const scaleOfOrder = p => (p.hash ? hashScale : 1);
const lsOrder = fitSpacing(orderPlaced, capT, M.orderW / M.orderCap, scaleOfOrder);
const order = placeText(orderPlaced, lsOrder, capT, M.orderCap * L, scaleOfOrder, { centerIn: ART_WIDTH_IN / 2, topIn: M.orderTop * L });

// ── Digits (Tw Cen MT). Spacing fixed from 0305 so every number has the same rhythm.
const capD = capHeight(TWCEN, '0');
const lsNum = fitSpacing(layout(TWCEN, '0305'), capD, M.numW0305 / M.numH);
const digits = {};
for (const ch of '0123456789') {
  const g = TWCEN.layout(ch).glyphs[0];
  digits[ch] = {
    d: g.path.toSVG(),
    advance: g.advanceWidth,
    minX: g.bbox.minX, maxX: g.bbox.maxX, minY: -g.bbox.maxY, maxY: -g.bbox.minY,
  };
}

// ── Globe: the repo's solid globe, with its ink box measured from a render.
const globeSrc = fs.readFileSync(path.join(ROOT, 'public/shirt-designs/globe.svg'), 'utf8');
const globeInner = /<g[\s\S]*<\/g>/.exec(globeSrc)[0].replace(/fill="currentColor"/g, '').replace(/\s+/g, ' ');
const probe = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="4096" height="4096" viewBox="0 0 1024 1024"><g fill="#000">${globeInner}</g></svg>`).render();
const px = probe.pixels;
let gx0 = 1e9, gy0 = 1e9, gx1 = -1, gy1 = -1;
for (let y = 0; y < probe.height; y++) for (let x = 0; x < probe.width; x++) {
  if (px[(y * probe.width + x) * 4 + 3] > 127) { if (x < gx0) gx0 = x; if (x > gx1) gx1 = x; if (y < gy0) gy0 = y; if (y > gy1) gy1 = y; }
}
const gs = 1024 / 4096;
const globeBounds = { x: r(gx0 * gs, 3), y: r(gy0 * gs, 3), w: r((gx1 + 1 - gx0) * gs, 3), h: r((gy1 + 1 - gy0) * gs, 3) };

// ── Write the module.
const numberTopIn = (M.orderTop + M.orderCap + M.numGap) * L;
const out = `/* eslint-disable */
// GENERATED by scripts/print-art/build-print-art.cjs. Do not edit by hand.
// Outlines from Berlin Sans FB Demi, Tw Cen MT and Arial Bold; layout
// measured from Kevin's hand-printed shirt (2026-12-03).

/** Back screen art in inches, top of CHANGE THE WORLD at y=0, ${ART_WIDTH_IN}in wide. */
export const BACK_ART = {
  widthIn: ${ART_WIDTH_IN},
  /** Inches from the top of CHANGE THE WORLD to the bottom of ORDER #. */
  orderBottomIn: ${r(order.box.top + order.box.h)},
  svg: ${JSON.stringify(ctw.svg + logo + order.svg)},
} as const;

/** The number under ORDER #: Tw Cen MT digits, in font units (y down, baseline 0). */
export const NUMBER_ART = {
  topIn: ${r(numberTopIn)},
  /** Height of the digit 0 (its ink box) on the shirt. */
  digitHeightIn: ${r(M.numH * L)},
  /** Ink height of 0 in font units; scale = digitHeightIn / capUnits. */
  capUnits: ${capD},
  /** Extra spacing after each digit, font units. */
  spacingUnits: ${r(lsNum, 2)},
  centerIn: ${ART_WIDTH_IN / 2},
  digits: ${JSON.stringify(digits)} as Record<string, { d: string; advance: number; minX: number; maxX: number; minY: number; maxY: number }>,
} as const;

/** The solid globe, in its own 1024-unit box. bounds is the visible ink inside that box. */
export const GLOBE_ART = {
  viewBox: 1024,
  bounds: ${JSON.stringify(globeBounds)},
  svg: ${JSON.stringify(globeInner)},
} as const;
`;
fs.writeFileSync(path.join(ROOT, 'src/lib/printful/print-art.generated.ts'), out);
console.log({ L: r(L), lsCtw: r(lsCtw, 1), lsOrder: r(lsOrder, 1), lsNum: r(lsNum, 1), ctw: ctw.box, order: order.box, numberTopIn: r(numberTopIn), globeBounds, bytes: out.length });
