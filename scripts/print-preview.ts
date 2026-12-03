/**
 * Render the Printful print files locally and LOOK at them before any
 * order goes out. Writes the full-size PNGs Printful would receive
 * (every front area and both inks, plus the back for one number) and a
 * contact sheet that draws each file at true relative size on a
 * shirt-colored ground, with the print area outlined.
 *
 *   npx tsx scripts/print-preview.ts [number] [outDir]
 *
 * Defaults: number 305, outDir ./out/print-preview. Same renderer the
 * live /print routes use (src/lib/printful/print-files.ts), so what you
 * see here is what Printful gets.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { BACK_AREA, FRONT_AREAS, FRONT_DESIGNS, backPlacementSvg, frontPlacementSvg, renderPng, type Ink } from '../src/lib/printful/print-files';

const SHEET_DPI = 20; // contact sheet scale: 20px per inch
const GROUND: Record<Ink, string> = { white: '#1a1a1a', black: '#f2efe8' };

async function tile(png: Buffer, wIn: number, hIn: number, ink: Ink, label: string): Promise<Buffer> {
  const w = Math.round(wIn * SHEET_DPI);
  const h = Math.round(hIn * SHEET_DPI);
  const art = await sharp(png).resize(w, h).png().toBuffer();
  const line = ink === 'white' ? '#555' : '#bbb';
  const text = ink === 'white' ? '#ddd' : '#333';
  const frame = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w + 20}" height="${h + 50}">` +
      `<rect x="10" y="10" width="${w}" height="${h}" fill="none" stroke="${line}" stroke-dasharray="4 4"/>` +
      `<text x="10" y="${h + 36}" font-family="Arial" font-size="14" fill="${text}">${label}</text></svg>`
  );
  return sharp({ create: { width: w + 20, height: h + 50, channels: 4, background: GROUND[ink] } })
    .composite([{ input: art, left: 10, top: 10 }, { input: frame, left: 0, top: 0 }])
    .png()
    .toBuffer();
}

async function main() {
  const num = parseInt(process.argv[2] || '305', 10);
  const out = path.resolve(process.argv[3] || 'out/print-preview');
  await mkdir(out, { recursive: true });

  for (const ink of ['white', 'black'] as Ink[]) {
    const tiles: Buffer[] = [];
    const back = await renderPng(backPlacementSvg(num, ink));
    await writeFile(path.join(out, `back-${num}-${ink}.png`), back);
    tiles.push(await tile(back, BACK_AREA.w, BACK_AREA.h, ink, `back, all sizes (${BACK_AREA.w} x ${BACK_AREA.h}in)`));
    for (const design of FRONT_DESIGNS) {
      for (const area of Object.values(FRONT_AREAS)) {
        const png = await renderPng(frontPlacementSvg(ink, area, design));
        await writeFile(path.join(out, `front-${design}-${area.key}-${ink}.png`), png);
        tiles.push(await tile(png, area.w, area.h, ink, `${design} ${area.key} (${area.w} x ${area.h}in)`));
      }
    }
    // One row, bottoms aligned, at true relative size.
    const metas = await Promise.all(tiles.map(t => sharp(t).metadata()));
    const width = metas.reduce((s, m) => s + (m.width || 0), 0);
    const height = Math.max(...metas.map(m => m.height || 0));
    let x = 0;
    const layers = tiles.map((t, i) => {
      const l = { input: t, left: x, top: height - (metas[i].height || 0) };
      x += metas[i].width || 0;
      return l;
    });
    await sharp({ create: { width, height, channels: 4, background: GROUND[ink] } })
      .composite(layers)
      .png()
      .toFile(path.join(out, `sheet-${ink}-ink.png`));
    console.log(ink, 'ink:', tiles.length, 'files');
  }
  console.log('written to', out);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
