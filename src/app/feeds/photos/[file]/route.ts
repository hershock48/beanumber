/**
 * The shop's photos as JPEGs for the Facebook and Instagram product
 * list. Meta does not take WebP, and a clear background turns black in
 * a JPEG, so each sits on the panel color the shop page puts behind it.
 * Made when the site is built; a file not on the list is a 404.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { mockupPanel } from '@/lib/mockups';
import { feedPhotos } from '@/lib/social-catalog';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return feedPhotos().map(p => ({ file: p.file }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const photo = feedPhotos().find(p => p.file === file);
  if (!photo) return new Response('Not found', { status: 404 });
  const webp = await readFile(path.join(process.cwd(), 'public', photo.source));
  const jpeg = await sharp(webp).flatten({ background: mockupPanel(photo.hex) }).jpeg({ quality: 88 }).toBuffer();
  return new Response(new Uint8Array(jpeg), {
    headers: { 'Content-Type': 'image/jpeg', 'X-Robots-Tag': 'noindex' },
  });
}
