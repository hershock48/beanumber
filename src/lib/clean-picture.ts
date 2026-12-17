import sharp from 'sharp';

/**
 * Re-save a phone picture as a plain JPEG: right way up, 1600px at most,
 * and without anything the phone wrote into the file, the GPS location
 * included. Throws when the bytes aren't a picture we can open.
 */
export function cleanPicture(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes)
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 84 })
    .toBuffer();
}
