/**
 * GET /print/front/globe.png?ink=white|black&area=tee-lg
 * GET /print/front/ornament.png?ink=white|black&area=hoodie-xl
 *
 * The front print file (the globe), drawn on the whole print area named
 * by `area` (FRONT_AREAS in print-files.ts), so the globe prints the
 * same size on every garment size. Same caching rules as the back file.
 * The segment names the design (FRONT_DESIGNS in print-files.ts): globe
 * every day, ornament for Christmas.
 */

import { NextRequest, NextResponse } from 'next/server';
import { frontPlacementSvg, parseFrontArea, parseFrontDesign, parseInk, renderPng } from '@/lib/printful/print-files';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, ctx: { params: Promise<{ design: string }> }) {
  const { design } = await ctx.params;
  const name = design.replace(/\.png$/i, '');
  const frontDesign = parseFrontDesign(name);
  if (!frontDesign) {
    return NextResponse.json({ error: 'Unknown design' }, { status: 404 });
  }
  const ink = parseInk(request.nextUrl.searchParams.get('ink'));
  const area = parseFrontArea(request.nextUrl.searchParams.get('area'));
  if (!area) {
    return NextResponse.json({ error: 'Unknown print area' }, { status: 400 });
  }
  try {
    const svg = frontPlacementSvg(ink, area, frontDesign);
    const png = await renderPng(svg);
    return new NextResponse(new Uint8Array(png), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Disposition': `inline; filename="ban-front-${name}-${area.key}-${ink}.png"`,
      },
    });
  } catch (err) {
    console.error('[print/front] render failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Render failed' }, { status: 500 });
  }
}
