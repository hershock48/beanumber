/**
 * Print files for the Printful line.
 *
 * Printful takes each placement as a URL it fetches once and caches
 * against that URL. So everything that changes the file lives in the URL:
 *
 *   /print/back/47.png?ink=white                 back for #47, white ink
 *   /print/back/47.png?ink=white&area=youth-sm   the same on the youth XS to M area
 *   /print/front/globe.png?ink=white&area=tee     front, sized to one print area
 *   /print/front/ornament.png?ink=white&area=ls   Christmas front (FRONT_DESIGNS)
 *
 * Every file is a full print area at 300 DPI, so Printful maps it 1:1
 * and the art prints at the inches set here. The layout matches Kevin's
 * hand-printed shirt (measured from his photos 2026-12-03, sample order
 * placed in Printful's designer the same day):
 *
 *   back:  CHANGE THE WORLD 9.5in wide, its top 3.62in below the top of
 *          the 12 x 16in back area, centered. Logo, ORDER # and the
 *          number below it in the shirt's proportions (print-art.generated.ts).
 *   front: the globe 8.8in wide, centered, top 2.585in below the top of
 *          the front area.
 *
 * The back area is 12 x 16in on every adult garment and size, so one
 * back file serves them all; youth XS to M get a 10 x 12in file with the
 * layout at 80% (BACK_AREAS). Front areas change with the size on the
 * youth tee and the hoodie, so the front file is drawn per area
 * (FRONT_AREAS) to keep the globe the same 8.8in on every adult size.
 *
 * Glyphs come pre-outlined from scripts/print-art/build-print-art.cjs, so
 * no font files are read at render time. Printful caches by URL: bump
 * PRINT_VERSION after any layout change so every file is fetched fresh.
 */

import { BACK_ART, GLOBE_ART, NUMBER_ART } from './print-art.generated';
import { SLEEVE_ART } from './sleeve-art.generated';

export const PRINT_VERSION = '2';

const DPI = 300;

/**
 * gold is the Gold Edition's ink: the site's gold, printed as a flat DTG
 * color (Printful has no metallic DTG ink), on black garments only.
 */
export type Ink = 'white' | 'black' | 'gold';
const INK_HEX: Record<Ink, string> = { white: '#ffffff', black: '#000000', gold: '#D4A843' };

export type Garment =
  | 'tee'
  | 'long-sleeve'
  | 'hoodie'
  | 'crewneck'
  | 'youth-hoodie'
  | 'youth-crewneck'
  | 'toddler-tee'
  | 'baby-bodysuit'
  | 'tote'
  | 'mug'
  | 'ornament'
  | 'sticker';

/** Pieces printed as a whole object (sublimation, stickers): no front/back garment areas, see PIECE_FILES. */
const OBJECTS: ReadonlySet<Garment> = new Set<Garment>(['mug', 'ornament', 'sticker']);
export function isObjectPiece(garment: Garment): boolean {
  return OBJECTS.has(garment);
}

// ── Print areas ─────────────────────────────────────────────────

const BACK_ART_TOP_IN = 3.6205; // from the sample order (Printful designer, XL)

/** Youth XS to M (Gildan 5000B) print on a 10 x 12in area, so the whole layout shrinks to 80%. */
const YOUTH_SM_SCALE = 0.8;
const YOUTH_SM_SIZES = new Set(['Youth XS', 'Youth S', 'Youth M']);

export interface BackArea {
  /** Key used in the print URL. 'std' is left out of the URL. */
  key: string;
  w: number;
  h: number;
  /** Size of the art against the adult layout (1 = CHANGE THE WORLD 9.5in wide). */
  scale: number;
  /** Inches from the top of the area to the top of the art. Default: the adult 3.62in times scale. */
  top?: number;
}

/**
 * Back print areas. Every adult garment and size is 12 x 16in. Youth
 * XS to M is 10 x 12in (Printful file guidelines, checked 2026-12-03),
 * where the art runs at 80%: 7.6in wide, 2.9in down.
 */
export const BACK_AREAS: Record<string, BackArea> = {
  std: { key: 'std', w: 12, h: 16, scale: 1 },
  'youth-sm': { key: 'youth-sm', w: 10, h: 12, scale: YOUTH_SM_SCALE },
  // Crewneck (Gildan 18000) size S: 11.5 x 15.3in (file guidelines,
  // checked 2026-12-04). The art fits at full size; M and up are std.
  'crew-s': { key: 'crew-s', w: 11.5, h: 15.3, scale: 1 },
  // Kids pieces and the tote (2026-12-04). Areas from Printful's designer
  // (get-generator-design-data), one area per product for every size.
  // Youth hoodie (Gildan 18500B): 11.5 x 13.8in, the youth tee's 80%.
  'youth-hoodie': { key: 'youth-hoodie', w: 11.5, h: 13.8, scale: YOUTH_SM_SCALE },
  // Toddler tee (Bella+Canvas 3001T) and baby one-piece (100B): 7 x 8in.
  // The art sits 1in down so it fits: 5.7in wide on the toddler tee,
  // 4.75in on the one-piece.
  toddler: { key: 'toddler', w: 7, h: 8, scale: 0.6, top: 1 },
  baby: { key: 'baby', w: 7, h: 8, scale: 0.5, top: 1 },
  // Eco tote (Econscious EC8000): 10 x 10in, art 7.6in wide, 0.8in down.
  tote: { key: 'tote', w: 10, h: 10, scale: 0.8, top: 0.8 },
};
export const BACK_AREA = BACK_AREAS.std;

export function backAreaFor(garment: Garment, size: string): BackArea {
  if (garment === 'tee' && YOUTH_SM_SIZES.has(size)) return BACK_AREAS['youth-sm'];
  if (garment === 'crewneck' && size === 'S') return BACK_AREAS['crew-s'];
  if (garment === 'youth-hoodie') return BACK_AREAS['youth-hoodie'];
  if (garment === 'youth-crewneck') return BACK_AREAS['youth-sm'];
  if (garment === 'toddler-tee') return BACK_AREAS.toddler;
  if (garment === 'baby-bodysuit') return BACK_AREAS.baby;
  if (garment === 'tote') return BACK_AREAS.tote;
  if (isObjectPiece(garment)) throw new Error(`No back area for ${garment}`);
  return BACK_AREAS.std;
}

export function parseBackArea(value: string | null): BackArea | null {
  if (!value) return BACK_AREAS.std;
  return Object.prototype.hasOwnProperty.call(BACK_AREAS, value) ? BACK_AREAS[value] : null;
}

const GLOBE_WIDTH_IN = 8.8;

export interface FrontArea {
  /** Key used in the print URL. */
  key: string;
  /** Printful placement the file is sent as. */
  placement: 'front' | 'front_large';
  w: number;
  h: number;
  /** Inches from the top of this area to the top of the globe. */
  globeTop: number;
  /** Size of the art against the adult layout (1 = globe 8.8in wide). */
  scale: number;
}

/**
 * Front print areas from Printful's file guidelines (checked 2026-12-03).
 *
 * tee (Gildan 5000, and 5000B youth L and XL): one 12 x 16in area.
 *   globeTop 2.585in matches the long sleeve; the sample order confirms it.
 * youth-sm (Gildan 5000B XS to M): 10 x 12in, the layout at 80%.
 * long-sleeve (Gildan 2400): one 12 x 16in area for all sizes.
 *   Printful scales prints on these garments by size itself, so small
 *   sizes come out smaller whatever we send.
 * hoodie (Gildan 18500): the area grows with the size, S 11in square to
 *   2XL 14in. The globe sits 1in down so it clears the pouch on every
 *   size. PLACEHOLDER placement: no hoodie sample yet.
 */
export const FRONT_AREAS: Record<string, FrontArea> = {
  'tee': { key: 'tee', placement: 'front', w: 12, h: 16, globeTop: 2.585, scale: 1 },
  'youth-sm': { key: 'youth-sm', placement: 'front', w: 10, h: 12, globeTop: 2.585 * YOUTH_SM_SCALE, scale: YOUTH_SM_SCALE },
  'ls': { key: 'ls', placement: 'front', w: 12, h: 16, globeTop: 2.585, scale: 1 },
  // Crewneck (Gildan 18000): S is 11.5 x 15.3in, M and up 12 x 16in
  // (file guidelines, checked 2026-12-04). PLACEHOLDER placement: no
  // crewneck sample yet; the globe sits where it does on the tee.
  'crew-s': { key: 'crew-s', placement: 'front', w: 11.5, h: 15.3, globeTop: 2.585, scale: 1 },
  'crew': { key: 'crew', placement: 'front', w: 12, h: 16, globeTop: 2.585, scale: 1 },
  'hoodie-s': { key: 'hoodie-s', placement: 'front', w: 11, h: 11, globeTop: 1, scale: 1 },
  'hoodie-m': { key: 'hoodie-m', placement: 'front', w: 11.5, h: 11.5, globeTop: 1, scale: 1 },
  'hoodie-l': { key: 'hoodie-l', placement: 'front', w: 12, h: 12, globeTop: 1, scale: 1 },
  'hoodie-xl': { key: 'hoodie-xl', placement: 'front', w: 13, h: 13, globeTop: 1, scale: 1 },
  'hoodie-2xl': { key: 'hoodie-2xl', placement: 'front', w: 14, h: 14, globeTop: 1, scale: 1 },
  // Youth hoodie (18500B): 11.5 x 9.2in for every size, the globe at the
  // youth tee's 80% and 1in down to clear the pouch. The youth crewneck
  // (18000B) is 10 x 12in, the same as youth-sm.
  'youth-hoodie': { key: 'youth-hoodie', placement: 'front', w: 11.5, h: 9.2, globeTop: 1, scale: YOUTH_SM_SCALE },
  // Toddler tee and baby one-piece: 7 x 8in. Tote: 10 x 10in.
  toddler: { key: 'toddler', placement: 'front', w: 7, h: 8, globeTop: 1, scale: 0.6 },
  baby: { key: 'baby', placement: 'front', w: 7, h: 8, globeTop: 1, scale: 0.5 },
  tote: { key: 'tote', placement: 'front', w: 10, h: 10, globeTop: 1.4, scale: 0.8 },
};

/** The front area a garment and size prints on. Unknown sizes fall back to the largest area. */
export function frontAreaFor(garment: Garment, size: string): FrontArea {
  if (garment === 'tee') return FRONT_AREAS[YOUTH_SM_SIZES.has(size) ? 'youth-sm' : 'tee'];
  if (garment === 'long-sleeve') return FRONT_AREAS.ls;
  if (garment === 'crewneck') return FRONT_AREAS[size === 'S' ? 'crew-s' : 'crew'];
  if (garment === 'youth-hoodie') return FRONT_AREAS['youth-hoodie'];
  if (garment === 'youth-crewneck') return FRONT_AREAS['youth-sm'];
  if (garment === 'toddler-tee') return FRONT_AREAS.toddler;
  if (garment === 'baby-bodysuit') return FRONT_AREAS.baby;
  if (garment === 'tote') return FRONT_AREAS.tote;
  if (garment !== 'hoodie') throw new Error(`No front area for ${garment}`);
  switch (size) {
    case 'S': return FRONT_AREAS['hoodie-s'];
    case 'M': return FRONT_AREAS['hoodie-m'];
    case 'L': return FRONT_AREAS['hoodie-l'];
    case 'XL': return FRONT_AREAS['hoodie-xl'];
    default: return FRONT_AREAS['hoodie-2xl'];
  }
}

export function parseFrontArea(value: string | null): FrontArea | null {
  return value && Object.prototype.hasOwnProperty.call(FRONT_AREAS, value) ? FRONT_AREAS[value] : null;
}

function px(inches: number): number {
  return Math.round(inches * DPI);
}

const n = (v: number, p = 4) => Number(v.toFixed(p));

// ── Back ────────────────────────────────────────────────────────

/** The number in its place under ORDER # on the back art. */
function numberGroup(label: string): { svg: string; widthIn: number } {
  return digitsGroup(label, NUMBER_ART.centerIn, NUMBER_ART.topIn, NUMBER_ART.digitHeightIn);
}

/**
 * The number set in the outlined Tw Cen digits, centered on centerIn
 * with its top at topIn and digits heightIn tall: returns the group and
 * its width, in inches.
 */
function digitsGroup(label: string, centerIn: number, topIn: number, heightIn: number): { svg: string; widthIn: number } {
  const k = heightIn / NUMBER_ART.capUnits; // inches per font unit
  let x = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  const paths: string[] = [];
  for (const ch of label) {
    const g = NUMBER_ART.digits[ch];
    if (!g) throw new Error(`No glyph for "${ch}"`);
    paths.push(`<path transform="translate(${n(x, 2)} 0) scale(1 -1)" d="${g.d}"/>`);
    minX = Math.min(minX, x + g.minX);
    maxX = Math.max(maxX, x + g.maxX);
    minY = Math.min(minY, g.minY);
    x += g.advance + NUMBER_ART.spacingUnits;
  }
  const widthIn = (maxX - minX) * k;
  const left = centerIn - widthIn / 2 - minX * k;
  const top = topIn - minY * k;
  return {
    svg: `<g transform="translate(${n(left)} ${n(top)}) scale(${n(k, 8)})">${paths.join('')}</g>`,
    widthIn,
  };
}

/** Shirt numbers print as four digits, 0305. */
export function numberLabel(shirtNumber: number): string {
  return String(shirtNumber).padStart(4, '0');
}

/** Height of the back art (CHANGE THE WORLD to the bottom of the number), inches, adult scale. */
export const BACK_ART_HEIGHT_IN = NUMBER_ART.topIn + NUMBER_ART.digitHeightIn;

/** Full back area at 300 DPI: screen art plus the number, in the ink color, sized to the area. */
export function backPlacementSvg(shirtNumber: number, ink: Ink, area: BackArea = BACK_AREAS.std): string {
  const color = INK_HEX[ink];
  const num = numberGroup(numberLabel(shirtNumber));
  const s = area.scale;
  const top = area.top ?? BACK_ART_TOP_IN * s;
  if (BACK_ART.widthIn * s > area.w || top + BACK_ART_HEIGHT_IN * s > area.h) {
    throw new Error(`Back art does not fit print area ${area.key}`);
  }
  const left = (area.w - BACK_ART.widthIn * s) / 2;
  const w = px(area.w);
  const h = px(area.h);
  const scaled = s === 1 ? '' : ` scale(${s})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <g fill="${color}" stroke="none" transform="scale(${DPI}) translate(${n(left)} ${n(top)})${scaled}">${BACK_ART.svg}${num.svg}</g>
</svg>`;
}

// ── Front ───────────────────────────────────────────────────────

/**
 * Front designs. globe is the everyday front. ornament is the Christmas
 * front (2026-12-03): the same globe with an ornament cap and hanger
 * loop on top, which adds 1.66in above the globe.
 */
export type FrontDesign = 'globe' | 'ornament';
export const FRONT_DESIGNS: readonly FrontDesign[] = ['globe', 'ornament'];

export function parseFrontDesign(value: string): FrontDesign | null {
  return (FRONT_DESIGNS as readonly string[]).includes(value) ? (value as FrontDesign) : null;
}

/**
 * The ornament cap and loop, drawn in the globe's 1024-unit box so they
 * scale with it. The lip sits on the top of the ring (y 275.25); the top
 * of the loop is ORNAMENT_TOP. Ridges are knocked out of a tapered crown.
 */
const ORNAMENT_TOP = 183.5;
const ORNAMENT_CAP = (() => {
  const cx = 511, top = 228, bot = 262, wTop = 80, wBot = 92;
  const L = cx - wTop / 2, R = cx + wTop / 2;
  const crown = `M${L} ${top + 5} Q${L} ${top} ${L + 5} ${top} L${R - 5} ${top} Q${R} ${top} ${R} ${top + 5} L${cx + wBot / 2} ${bot} L${cx - wBot / 2} ${bot} Z`;
  let ridges = '';
  for (let i = -2; i <= 2; i++) {
    ridges += `<rect x="${cx + i * 15 - 1.75}" y="${top + 9}" width="3.5" height="${bot - top - 13}" rx="1.75" fill="#000"/>`;
  }
  return (
    `<mask id="ornament-ridges" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><rect width="1024" height="1024" fill="#fff"/>${ridges}</mask>` +
    `<path d="${crown}" mask="url(#ornament-ridges)"/>` +
    `<rect x="${cx - 52}" y="${bot + 4}" width="104" height="14" rx="5"/>` +
    `<circle cx="${cx}" cy="${top - 22}" r="17" fill="none" stroke="currentColor" stroke-width="11"/>`
  );
})();

/** Height of a front design's ink, in inches, with the globe 8.8in wide (times scale). */
export function frontArtHeightIn(design: FrontDesign, scale = 1): number {
  const b = GLOBE_ART.bounds;
  const k = (GLOBE_WIDTH_IN * scale) / b.w;
  const artTop = design === 'ornament' ? ORNAMENT_TOP : b.y;
  return (b.y + b.h - artTop) * k;
}

/**
 * Full front area at 300 DPI: the design, globe 8.8in wide (times the
 * area's scale), centered. The top of the art sits globeTop down, or
 * higher when the area is too short to hold it there (the ornament on
 * the small hoodie sizes).
 */
export function frontPlacementSvg(ink: Ink, area: FrontArea, design: FrontDesign = 'globe'): string {
  const color = INK_HEX[ink];
  const b = GLOBE_ART.bounds;
  const globeW = GLOBE_WIDTH_IN * area.scale;
  const k = globeW / b.w; // inches per globe unit
  const artTop = design === 'ornament' ? ORNAMENT_TOP : b.y;
  const artH = frontArtHeightIn(design, area.scale);
  if (artH > area.h || globeW > area.w) throw new Error(`${design} does not fit print area ${area.key}`);
  const topIn = Math.min(area.globeTop, area.h - artH);
  const left = (area.w - globeW) / 2 - b.x * k;
  const top = topIn - artTop * k;
  const w = px(area.w);
  const h = px(area.h);
  const extra = design === 'ornament' ? ORNAMENT_CAP : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <g fill="${color}" color="${color}" stroke="none" transform="scale(${DPI}) translate(${n(left)} ${n(top)}) scale(${n(k, 8)})">${GLOBE_ART.svg}${extra}</g>
</svg>`;
}

// ── Sleeve ──────────────────────────────────────────────────────

/**
 * The left-sleeve print: "Every Number has a name." in two lines
 * (sleeve-art.generated.ts), sent as placement sleeve_left. The Gold
 * Edition tee and long sleeve carry it; hoodie sleeves are another
 * shape and have none.
 *
 * tee (Gildan 5000): Printful's 4 x 3.5in short-sleeve area, the art as
 *   generated, 2.75in wide.
 * ls (Gildan 2400): 3 x 12in running down the arm, every size (file
 *   guidelines, checked 2026-12-07). The same two lines, 2.5in wide so
 *   they clear the 3in width, 0.4in down from the top of the area. That
 *   is as high as the area lets them sit: in Printful's mockup the area
 *   starts well below the shoulder seam, so the lines land on the upper
 *   arm above the elbow. PLACEHOLDER placement: no long sleeve sample yet.
 */
export interface SleeveArea {
  /** Key used in the print URL. */
  key: string;
  w: number;
  h: number;
  /** Width of the tagline's ink, inches. */
  inkW: number;
  /** Inches from the top of the area to the top of the ink. */
  inkTop: number;
}
export const SLEEVE_AREAS: Record<string, SleeveArea> = {
  tee: { key: 'tee', w: SLEEVE_ART.areaIn.w, h: SLEEVE_ART.areaIn.h, inkW: SLEEVE_ART.inkIn.w, inkTop: SLEEVE_ART.inkIn.top },
  ls: { key: 'ls', w: 3, h: 12, inkW: 2.5, inkTop: 0.4 },
};

/** The sleeve area a garment prints on, or null when it takes no sleeve print. */
export function sleeveAreaFor(garment: Garment): SleeveArea | null {
  if (garment === 'tee') return SLEEVE_AREAS.tee;
  if (garment === 'long-sleeve') return SLEEVE_AREAS.ls;
  return null;
}

export function parseSleeveArea(value: string | null): SleeveArea | null {
  if (!value) return SLEEVE_AREAS.tee;
  return Object.prototype.hasOwnProperty.call(SLEEVE_AREAS, value) ? SLEEVE_AREAS[value] : null;
}

export type SleevePrint = 'tagline';
export const SLEEVE_PRINTS: readonly SleevePrint[] = ['tagline'];
export const SLEEVE_PLACEMENT = 'sleeve_left';

export function parseSleevePrint(value: string): SleevePrint | null {
  return (SLEEVE_PRINTS as readonly string[]).includes(value) ? (value as SleevePrint) : null;
}

export function sleevePlacementSvg(ink: Ink, area: SleeveArea = SLEEVE_AREAS.tee): string {
  const color = INK_HEX[ink];
  const w = px(area.w);
  const h = px(area.h);
  // The tee's file is the art exactly as generated.
  if (area.key === 'tee') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <g fill="${color}" stroke="none" transform="scale(${DPI / SLEEVE_ART.unitsPerIn})">${SLEEVE_ART.svg}</g>
</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <g fill="${color}" stroke="none" transform="scale(${DPI})">${taglineGroup(area.w / 2, area.inkTop, area.inkW).svg}</g>
</svg>`;
}

// ── Mug, sticker, ornament ──────────────────────────────────────

/**
 * Pieces printed whole rather than on a garment's front and back
 * (2026-12-04). Each file is the product's full print area at 300 DPI,
 * from Printful's designer:
 *
 *   mug       White Glossy Mug 11oz, one 9 x 3.5in wrap ("default").
 *             The globe on one side, the shirt's back art (with the
 *             number) on the other, black on the white mug.
 *   sticker   Kiss-Cut Sticker 3 x 3in ("default"). A black disc with
 *             the globe and the number in white; the cut follows the disc.
 *   ornament  Metal Christmas Ornament, Round, 3.75 x 3.75in front and
 *             back ("cover": Printful trims to the circle). Black with
 *             the gold globe in front; "Every Number has a name." and
 *             the number in gold on the back.
 */
export type PieceFile = 'mug' | 'sticker' | 'ornament-front' | 'ornament-back';
export const PIECE_AREAS: Record<PieceFile, { w: number; h: number }> = {
  mug: { w: 9, h: 3.5 },
  sticker: { w: 3, h: 3 },
  'ornament-front': { w: 3.75, h: 3.75 },
  'ornament-back': { w: 3.75, h: 3.75 },
};
/** The dark the sticker disc and the ornament are printed in. */
const PIECE_DARK = '#0d0d0d';

/** The globe (or the ornament globe) centered on centerXIn, its top at topIn, widthIn wide. */
function globeGroup(centerXIn: number, topIn: number, widthIn: number, design: FrontDesign = 'globe'): string {
  const b = GLOBE_ART.bounds;
  const k = widthIn / b.w;
  const artTop = design === 'ornament' ? ORNAMENT_TOP : b.y;
  const left = centerXIn - widthIn / 2 - b.x * k;
  const top = topIn - artTop * k;
  return `<g transform="translate(${n(left)} ${n(top)}) scale(${n(k, 8)})">${GLOBE_ART.svg}${design === 'ornament' ? ORNAMENT_CAP : ''}</g>`;
}

/** Height of the globe's ink when drawn widthIn wide. */
function globeHeightIn(widthIn: number): number {
  return (GLOBE_ART.bounds.h / GLOBE_ART.bounds.w) * widthIn;
}

/** "Every Number has a name." centered on centerXIn, top of its ink at topIn, widthIn wide. Drawn in hundredths of an inch (see SLEEVE_ART). */
function taglineGroup(centerXIn: number, topIn: number, widthIn: number): { svg: string; heightIn: number } {
  const ink = SLEEVE_ART.inkIn;
  const t = widthIn / ink.w;
  const left = centerXIn - widthIn / 2 - ink.left * t;
  const top = topIn - ink.top * t;
  return {
    svg: `<g transform="translate(${n(left)} ${n(top)}) scale(${n(t / SLEEVE_ART.unitsPerIn, 8)})">${SLEEVE_ART.svg}</g>`,
    heightIn: (ink.bottom - ink.top) * t,
  };
}

function pieceSvgWrap(file: PieceFile, color: string, body: string, background = ''): string {
  const a = PIECE_AREAS[file];
  const w = px(a.w);
  const h = px(a.h);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${background}
  <g fill="${color}" color="${color}" stroke="none" transform="scale(${DPI})">${body}</g>
</svg>`;
}

/** The print file for a whole piece. `shirtNumber` is required for every file but the ornament front. */
export function pieceSvg(file: PieceFile, shirtNumber: number | null, ink: Ink): string {
  const color = INK_HEX[ink];
  const label = shirtNumber == null ? null : numberLabel(shirtNumber);
  if (file !== 'ornament-front' && label == null) throw new Error(`${file} needs a number`);
  switch (file) {
    case 'mug': {
      const { w, h } = PIECE_AREAS.mug;
      // Left half: the globe, 2.6in. Right half: the back art, 2.9in tall.
      const globeW = 2.6;
      const globe = globeGroup(w / 4, (h - globeHeightIn(globeW)) / 2, globeW);
      const s = 2.9 / BACK_ART_HEIGHT_IN;
      const left = (3 * w) / 4 - (BACK_ART.widthIn * s) / 2;
      const top = (h - BACK_ART_HEIGHT_IN * s) / 2;
      const back = `<g transform="translate(${n(left)} ${n(top)}) scale(${n(s, 6)})">${BACK_ART.svg}${numberGroup(label!).svg}</g>`;
      return pieceSvgWrap(file, color, globe + back);
    }
    case 'sticker': {
      const { w } = PIECE_AREAS.sticker;
      const c = w / 2;
      const disc = `<circle cx="${px(c)}" cy="${px(c)}" r="${px(1.45)}" fill="${PIECE_DARK}"/>`;
      const globe = globeGroup(c, 0.5, 1.45);
      const digits = digitsGroup(label!, c, 2.12, 0.34);
      return pieceSvgWrap(file, color, globe + digits.svg, disc);
    }
    case 'ornament-front': {
      const { w, h } = PIECE_AREAS[file];
      const bg = `<rect width="${px(w)}" height="${px(h)}" fill="${PIECE_DARK}"/>`;
      const globeW = 2.3;
      return pieceSvgWrap(file, color, globeGroup(w / 2, (h - globeHeightIn(globeW)) / 2, globeW), bg);
    }
    case 'ornament-back': {
      const { w, h } = PIECE_AREAS[file];
      const bg = `<rect width="${px(w)}" height="${px(h)}" fill="${PIECE_DARK}"/>`;
      const tag = taglineGroup(w / 2, 1.1, 2.3);
      const digits = digitsGroup(label!, w / 2, 1.1 + tag.heightIn + 0.36, 0.62);
      return pieceSvgWrap(file, color, tag.svg + digits.svg, bg);
    }
  }
}

/** Reads a /print/piece/ file name: "mug-412.png", "sticker-412.png", "ornament-back-412.png", "ornament-front.png". */
export function parsePieceFile(name: string): { file: PieceFile; shirtNumber: number | null } | null {
  if (name === 'ornament-front.png') return { file: 'ornament-front', shirtNumber: null };
  const m = /^(mug|sticker|ornament-back)-(\d{1,5})\.png$/.exec(name);
  if (!m) return null;
  const num = parseInt(m[2], 10);
  return num >= 1 ? { file: m[1] as PieceFile, shirtNumber: num } : null;
}

/** Rasterize an SVG string to a PNG buffer with resvg. Everything is paths, so no fonts are loaded. */
export async function renderPng(svg: string): Promise<Buffer> {
  const { Resvg } = await import('@resvg/resvg-js');
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: { loadSystemFonts: false },
    background: 'rgba(0,0,0,0)',
  });
  return Buffer.from(resvg.render().asPng());
}

// ── URLs Printful fetches ───────────────────────────────────────

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.beanumber.org').replace(/\/$/, '');
}

export function backPlacementUrl(shirtNumber: number, ink: Ink, area: BackArea = BACK_AREAS.std): string {
  const areaParam = area.key === 'std' ? '' : `&area=${area.key}`;
  return `${siteUrl()}/print/back/${shirtNumber}.png?ink=${ink}${areaParam}&v=${PRINT_VERSION}`;
}

export function frontPlacementUrl(ink: Ink, area: FrontArea, design: FrontDesign = 'globe'): string {
  return `${siteUrl()}/print/front/${design}.png?ink=${ink}&area=${area.key}&v=${PRINT_VERSION}`;
}

export function sleevePlacementUrl(ink: Ink, print: SleevePrint = 'tagline', area: SleeveArea = SLEEVE_AREAS.tee): string {
  const areaParam = area.key === 'tee' ? '' : `&area=${area.key}`;
  return `${siteUrl()}/print/sleeve/${print}.png?ink=${ink}${areaParam}&v=${PRINT_VERSION}`;
}

export function piecePlacementUrl(file: PieceFile, shirtNumber: number | null, ink: Ink): string {
  const name = shirtNumber == null ? file : `${file}-${shirtNumber}`;
  return `${siteUrl()}/print/piece/${name}.png?ink=${ink}&v=${PRINT_VERSION}`;
}

export interface PlacementFile {
  type: string;
  url: string;
}

/** What a product needs to know to print: see Product in products.ts. */
export interface Printable {
  garment: Garment;
  frontDesign?: FrontDesign;
  sleevePrint?: SleevePrint;
}

/**
 * Every file Printful gets for one piece: front and back on garments
 * and the tote (plus the Gold Edition sleeve), one wrap on the mug and
 * the sticker, front and back on the ornament.
 */
export function placementFiles(p: Printable, ink: Ink, size: string, shirtNumber: number): PlacementFile[] {
  switch (p.garment) {
    case 'mug':
      return [{ type: 'default', url: piecePlacementUrl('mug', shirtNumber, ink) }];
    case 'sticker':
      return [{ type: 'default', url: piecePlacementUrl('sticker', shirtNumber, ink) }];
    case 'ornament':
      return [
        { type: 'default', url: piecePlacementUrl('ornament-front', null, ink) },
        { type: 'back', url: piecePlacementUrl('ornament-back', shirtNumber, ink) },
      ];
    default: {
      const front = frontAreaFor(p.garment, size);
      const sleeve = p.sleevePrint ? sleeveAreaFor(p.garment) : null;
      return [
        // Printful's catalog names the front 'default' on every product; 'front' is only an alias.
        { type: front.placement === 'front' ? 'default' : front.placement, url: frontPlacementUrl(ink, front, p.frontDesign ?? 'globe') },
        { type: 'back', url: backPlacementUrl(shirtNumber, ink, backAreaFor(p.garment, size)) },
        // The Gold Edition's tagline on the left sleeve, tee and long sleeve.
        ...(p.sleevePrint && sleeve ? [{ type: SLEEVE_PLACEMENT, url: sleevePlacementUrl(ink, p.sleevePrint, sleeve) }] : []),
      ];
    }
  }
}

export function parseInk(value: string | null): Ink {
  return value === 'black' || value === 'gold' ? value : 'white';
}
