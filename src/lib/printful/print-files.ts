/**
 * Print files for the Printful line.
 *
 * Printful takes each placement as a URL it fetches once and caches
 * against that URL. So everything that changes the file lives in the URL:
 *
 *   /print/back/47.png?ink=white                 back for #47, white ink
 *   /print/front/globe.png?ink=white&area=tee-lg  front, sized to one print area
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
 * The back area is 12 x 16in on every garment and size, so one back file
 * serves every size. Front areas change with the size on the tee and the
 * hoodie, so the front file is drawn per area (FRONT_AREAS) to keep the
 * globe the same 8.8in on every size.
 *
 * Glyphs come pre-outlined from scripts/print-art/build-print-art.cjs, so
 * no font files are read at render time. Printful caches by URL: bump
 * PRINT_VERSION after any layout change so every file is fetched fresh.
 */

import { BACK_ART, GLOBE_ART, NUMBER_ART } from './print-art.generated';

export const PRINT_VERSION = '2';

const DPI = 300;

export type Ink = 'white' | 'black';
const INK_HEX: Record<Ink, string> = { white: '#ffffff', black: '#000000' };

export type Garment = 'tee' | 'long-sleeve' | 'hoodie';

// ── Print areas ─────────────────────────────────────────────────

export const BACK_AREA = { w: 12, h: 16 } as const;
const BACK_ART_TOP_IN = 3.6205; // from the sample order (Printful designer, XL)
const BACK_ART_LEFT_IN = (BACK_AREA.w - BACK_ART.widthIn) / 2;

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
}

/**
 * Front print areas from Printful's file guidelines (checked 2026-12-03).
 *
 * tee (Bella+Canvas 3001, "Large front print"): XS to M 11.5 x 13.8in,
 *   L and up 15 x 18in. globeTop 2.585in is what the sample order used
 *   on the large area. The small area is assumed to start at the same
 *   height below the collar; the first XS to M order confirms it.
 * long-sleeve (Gildan 2400): one 12 x 16in area for all sizes. Printful scales
 *   prints on this garment by size itself, so small sizes come out
 *   smaller whatever we send.
 * hoodie (Gildan 18500): the area grows with the size, S 11in square to
 *   2XL 14in. The globe sits 1in down so it clears the pouch on every
 *   size. PLACEHOLDER placement: no hoodie sample yet.
 */
export const FRONT_AREAS: Record<string, FrontArea> = {
  'tee-sm': { key: 'tee-sm', placement: 'front_large', w: 11.5, h: 13.8, globeTop: 2.585 },
  'tee-lg': { key: 'tee-lg', placement: 'front_large', w: 15, h: 18, globeTop: 2.585 },
  'ls': { key: 'ls', placement: 'front', w: 12, h: 16, globeTop: 2.585 },
  'hoodie-s': { key: 'hoodie-s', placement: 'front', w: 11, h: 11, globeTop: 1 },
  'hoodie-m': { key: 'hoodie-m', placement: 'front', w: 11.5, h: 11.5, globeTop: 1 },
  'hoodie-l': { key: 'hoodie-l', placement: 'front', w: 12, h: 12, globeTop: 1 },
  'hoodie-xl': { key: 'hoodie-xl', placement: 'front', w: 13, h: 13, globeTop: 1 },
  'hoodie-2xl': { key: 'hoodie-2xl', placement: 'front', w: 14, h: 14, globeTop: 1 },
};

const SMALL_TEE_SIZES = new Set(['XS', 'S', 'M']);

/** The front area a garment and size prints on. Unknown sizes fall back to the largest area. */
export function frontAreaFor(garment: Garment, size: string): FrontArea {
  if (garment === 'tee') return FRONT_AREAS[SMALL_TEE_SIZES.has(size) ? 'tee-sm' : 'tee-lg'];
  if (garment === 'long-sleeve') return FRONT_AREAS.ls;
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

/** The number set in the outlined Tw Cen digits: returns the group and its width, in inches. */
function numberGroup(label: string): { svg: string; widthIn: number } {
  const k = NUMBER_ART.digitHeightIn / NUMBER_ART.capUnits; // inches per font unit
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
  const left = NUMBER_ART.centerIn - widthIn / 2 - minX * k;
  const top = NUMBER_ART.topIn - minY * k;
  return {
    svg: `<g transform="translate(${n(left)} ${n(top)}) scale(${n(k, 8)})">${paths.join('')}</g>`,
    widthIn,
  };
}

/** Shirt numbers print as four digits, 0305. */
export function numberLabel(shirtNumber: number): string {
  return String(shirtNumber).padStart(4, '0');
}

/** Full back area (12 x 16in at 300 DPI): screen art plus the number, in the ink color. */
export function backPlacementSvg(shirtNumber: number, ink: Ink): string {
  const color = INK_HEX[ink];
  const num = numberGroup(numberLabel(shirtNumber));
  const w = px(BACK_AREA.w);
  const h = px(BACK_AREA.h);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <g fill="${color}" stroke="none" transform="scale(${DPI}) translate(${n(BACK_ART_LEFT_IN)} ${BACK_ART_TOP_IN})">${BACK_ART.svg}${num.svg}</g>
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

/** Height of a front design's ink, in inches, with the globe 8.8in wide. */
export function frontArtHeightIn(design: FrontDesign): number {
  const b = GLOBE_ART.bounds;
  const k = GLOBE_WIDTH_IN / b.w;
  const artTop = design === 'ornament' ? ORNAMENT_TOP : b.y;
  return (b.y + b.h - artTop) * k;
}

/**
 * Full front area at 300 DPI: the design, globe 8.8in wide, centered.
 * The top of the art sits globeTop down, or higher when the area is too
 * short to hold it there (the ornament on the small hoodie sizes).
 */
export function frontPlacementSvg(ink: Ink, area: FrontArea, design: FrontDesign = 'globe'): string {
  const color = INK_HEX[ink];
  const b = GLOBE_ART.bounds;
  const k = GLOBE_WIDTH_IN / b.w; // inches per globe unit
  const artTop = design === 'ornament' ? ORNAMENT_TOP : b.y;
  const artH = frontArtHeightIn(design);
  if (artH > area.h || GLOBE_WIDTH_IN > area.w) throw new Error(`${design} does not fit print area ${area.key}`);
  const topIn = Math.min(area.globeTop, area.h - artH);
  const left = (area.w - GLOBE_WIDTH_IN) / 2 - b.x * k;
  const top = topIn - artTop * k;
  const w = px(area.w);
  const h = px(area.h);
  const extra = design === 'ornament' ? ORNAMENT_CAP : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <g fill="${color}" color="${color}" stroke="none" transform="scale(${DPI}) translate(${n(left)} ${n(top)}) scale(${n(k, 8)})">${GLOBE_ART.svg}${extra}</g>
</svg>`;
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

export function backPlacementUrl(shirtNumber: number, ink: Ink): string {
  return `${siteUrl()}/print/back/${shirtNumber}.png?ink=${ink}&v=${PRINT_VERSION}`;
}

export function frontPlacementUrl(ink: Ink, area: FrontArea, design: FrontDesign = 'globe'): string {
  return `${siteUrl()}/print/front/${design}.png?ink=${ink}&area=${area.key}&v=${PRINT_VERSION}`;
}

export function parseInk(value: string | null): Ink {
  return value === 'black' ? 'black' : 'white';
}
