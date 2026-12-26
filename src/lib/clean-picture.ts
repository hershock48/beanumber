import sharp from 'sharp';

/**
 * Re-save a phone picture as a plain JPEG: right way up, 1600px at most,
 * and without anything the phone wrote into the file, the GPS location
 * included. Throws when the bytes aren't a picture we can open. A
 * picture with a harmless decoder warning (common in pictures passed
 * through chat apps) is still opened; only a real error refuses it.
 */
export function cleanPicture(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { failOn: 'error' })
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 84 })
    .toBuffer();
}
