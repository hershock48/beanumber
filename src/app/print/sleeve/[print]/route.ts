/**
 * GET /print/sleeve/tagline.png?ink=gold
 *
 * The left-sleeve print file: "Every Number has a name." on the 4 x 3.5in
 * short-sleeve area (sleevePlacementSvg in print-files.ts). The Gold
 * Edition sends it as placement sleeve_left. Same caching rules as the
 * back file: everything that changes the file is in the URL.
 */

import { NextRequest, NextResponse } from 'next/server';
import { parseInk, parseSleevePrint, renderPng, sleevePlacementSvg } from '@/lib/printful/print-files';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, ctx: { params: Promise<{ print: string }> }) {
  const { print } = await ctx.params;
  const name = print.replace(/\.png$/i, '');
  if (!parseSleevePrint(name)) {
    return NextResponse.json({ error: 'Unknown sleeve print' }, { status: 404 });
  }
  const ink = parseInk(request.nextUrl.searchParams.get('ink'));
  try {
    const png = await renderPng(sleevePlacementSvg(ink));
    return new NextResponse(new Uint8Array(png), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Disposition': `inline; filename="ban-sleeve-${name}-${ink}.png"`,
      },
    });
  } catch (err) {
    console.error('[print/sleeve] render failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Render failed' }, { status: 500 });
  }
}
