/**
 * GET /print/piece/mug-412.png?ink=black
 * GET /print/piece/sticker-412.png?ink=white
 * GET /print/piece/ornament-front.png?ink=gold
 * GET /print/piece/ornament-back-412.png?ink=gold
 *
 * Print files for the pieces printed whole (PIECE_FILES in
 * print-files.ts): the mug wrap, the sticker, and the two ornament
 * faces. Same caching rules as the back file: public, cached for a
 * year, and the version query string is how a layout change gets
 * fetched fresh.
 */

import { NextRequest, NextResponse } from 'next/server';
import { parseInk, parsePieceFile, pieceSvg, renderPng } from '@/lib/printful/print-files';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  const parsed = parsePieceFile(file.toLowerCase());
  if (!parsed) return NextResponse.json({ error: 'Unknown print file' }, { status: 404 });
  const ink = parseInk(request.nextUrl.searchParams.get('ink'));
  try {
    const png = await renderPng(pieceSvg(parsed.file, parsed.shirtNumber, ink));
    return new NextResponse(new Uint8Array(png), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Disposition': `inline; filename="ban-${file.replace(/\.png$/i, '')}-${ink}.png"`,
      },
    });
  } catch (err) {
    console.error('[print/piece] render failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Render failed' }, { status: 500 });
  }
}
