/**
 * Printful mockup photos for /shirts, one front and one back per color.
 *
 * Made in Kevin's Printful dashboard from the real print files
 * (templates 111450521 tee, 111451011 long sleeve, 111451233 hoodie) and
 * saved as 900px WebP in public/shirts/mockups. The backs show the number
 * on Kevin's sample, so every card that shows one says "Sample shown".
 *
 * Tees: /shirts/mockups/{productId}-{side}.webp (one color per product).
 * Seasonal: /shirts/mockups/{productId}-{color-slug}-{side}.webp.
 */

export type MockupSide = 'front' | 'back';

const slug = (s: string) => s.toLowerCase().replace(/\s+/g, '-');

/** Every product and color that has photos. Anything else falls back to the drawn preview. */
const HAVE: Record<string, string[] | true> = {
  onyx: true,
  meadow: true,
  blossom: true,
  sky: true,
  'long-sleeve': ['Black', 'Navy', 'Forest Green', 'White'],
  hoodie: ['Black', 'Navy', 'Forest Green', 'Sport Grey'],
};

export function mockupPhoto(productId: string, color: string | null, side: MockupSide): string | null {
  const have = HAVE[productId];
  if (!have) return null;
  if (have === true) return `/shirts/mockups/${productId}-${side}.webp`;
  if (!color || !have.includes(color)) return null;
  return `/shirts/mockups/${productId}-${slug(color)}-${side}.webp`;
}
