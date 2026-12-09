/**
 * Printful mockup photos for /shirts, one front and one back per color.
 *
 * Made in Kevin's Printful dashboard from the real print files
 * and saved as 900px WebP in public/shirts/mockups. The backs show the
 * number on Kevin's sample, so every card that shows one says "Sample shown".
 *
 * Templates: 111450521 tee, 111529420 Gold Edition, 111678552 Gold
 * Edition long sleeve, 111451011 long sleeve, 111451233 hoodie, 111528748 + 111528791 crewneck, 111528480 + 111528561
 * youth hoodie, 111528638 + 111528683 youth crewneck, 111528838 + 111528945
 * toddler tee, 111528990 + 111529018 baby one-piece, 111529062 + 111529099
 * tote, 111529167 mug, 111529229 sticker, 111529290 ornament.
 *
 * The clothing photos are Printful's mockups of a person wearing the
 * piece (2026-12-07; they were flat cutouts): "Women's" for the four
 * colorway tees and the Gold Edition tee, "Men's" for the long sleeve
 * and the Gold Edition long sleeve, "Women's 2" fronts and "Men's 2"
 * backs for the hoodie, "Women's Lifestyle" for the crewneck (see
 * below), "Boy's" for the youth hoodie and toddler tee,
 * "Girl's" for the youth crewneck (front cropped to her upper body) and
 * "Boy's 2" for the baby one-piece. Same model and pose for every color
 * of a piece.
 *
 * Sky and Blossom (2026-12-08) are Printful's "Women's" mockups, front
 * and back, from template 111450521: Kevin pointed out that nearly every
 * adult photo was a man, and about four in five buyers whose first name
 * tells are women. Onyx joined them the same day, on Kevin's word: its
 * template (111483903, "tee copy") printed 0001 on the back, which is a
 * real kid's number, so its back file was swapped for the white-ink 0305
 * one and the template saved before the photos were made. Meadow and
 * the Gold Edition tee joined them on 2026-12-09 (see "Smiling" below).
 * The home page's hero photo is
 * the same woman's Blossom back, cropped
 * (public/images/homepage/number-back-pink.webp).
 *
 * The saved templates do not hold every color. Onyx is in 111483903
 * ("tee copy") and long sleeve Forest Green in 111484027 ("long sleeve
 * copy"). Meadow, long sleeve Black and Navy, and hoodie Black, Navy and
 * Forest Green are in no template: those were rendered by Printful's
 * generator from the dashboard with the color changed, using the 0305
 * back file so the sample number matches across colors. They were
 * matched by eye to the old photos, not to a printed piece.
 *
 * Light Pink, Light Blue and Sand (2026-12-08) for the hoodie, crewneck
 * and long sleeve come from the saved templates: 111451233 hoodie (its
 * back file is now the 0305 one), 111528791 crewneck (the black-ink
 * template) and 111451011 long sleeve each hold those three colors.
 *
 * Hoodie fronts in Sand, Light Blue, Light Pink and Sport Grey
 * (2026-12-08) are Printful's "Women's 2" mockup from template
 * 111451233: a woman smiling at the camera. Kevin found the crewneck
 * woman soft and unsmiling as the face of the warm shelf, and the hoodie
 * was a man. The backs stay "Men's 2": his hood is up, so the whole
 * "Change the World" line shows, where her hood lies over it.
 *
 * Smiling (2026-12-09). Kevin asked for the photos nobody smiled in to
 * be changed: the dark hoodies, the crewneck, and the man in the Meadow
 * and Gold tees.
 *   - Hoodie fronts in Black, Navy and Forest Green are the same
 *     "Women's 2" woman as the light colors. No saved template holds
 *     those colors, so Printful's generator was asked for them directly
 *     with the white-ink front file from the white-ink crewneck template
 *     (111528748), set so the ornament lands where the black-ink one
 *     does on the light hoodies. Matched to the light photos, not to a
 *     printed piece.
 *   - The crewneck, all seven colors, front and back, is "Women's
 *     Lifestyle" from templates 111528748 (white ink: Black, Navy,
 *     Forest Green) and 111528791 (black ink: the other four). She has
 *     a big smile and the picture is sharp. Unlike the other clothing
 *     photos it is a photo with its own background (a room), not a
 *     cutout: Printful has no smiling cutout for this piece.
 *   - Meadow is "Women's" from template 111483903 with the color set to
 *     Military Green, and the Gold Edition tee is "Women's" from its own
 *     template 111529420. Both front and back. The Gold sleeve photo is
 *     unchanged (it shows no face).
 *
 * The tote photos are Printful's "Women's" mockups (a person carrying the
 * bag), not the flat ones, which read as a drawing.
 *
 * The ornament photos are composed, because Printful only offers a flat
 * render of the disc and on its own that reads as a sticker. Each one is
 * Printful's render (disc, hole and ribbon untouched, so the print is
 * exactly what Printful shows) with the ribbon carried up into a drawn
 * evergreen bough and a soft shadow behind it. Swap in a real photo once
 * a sample ornament is in hand.
 *
 * The mug's "front" is the globe side and its "back" the number side.
 * Both are Printful's "Lifestyle 3" mockups (hands holding the mug; the
 * pair where no finger covers the number), not
 * the cutouts on a blank ground.
 *
 * The sticker has no back. Its "front" is composed like the ornament:
 * our own print file on a drawn backing sheet with one edge peeled up
 * (scripts/sticker-photo.cjs), so it reads as a sticker and the number
 * is big enough to read. Its "back" is Printful's mockup of the sticker
 * on a notebook in someone's hand.
 *
 * The Gold Edition has a third photo, gold-sleeve.webp: its left-side
 * mockup cropped to the sleeve, because the sleeve line is what sets it
 * apart and the front and back barely show it (mockupDetail). The Gold
 * Edition long sleeve has one too, gold-long-sleeve-sleeve.webp. Printful
 * has no left-side download for the long sleeve, so that one is cropped
 * from the designer's 800px side view of the saved template.
 *
 * Tees and the Gold pieces: /shirts/mockups/{productId}-{side}.webp (one
 * color per product).
 * Everything else: /shirts/mockups/{productId}-{color-slug}-{side}.webp.
 */

export type MockupSide = 'front' | 'back';

const slug = (s: string) => s.toLowerCase().replace(/\s+/g, '-');

/** Every product and color that has photos. Anything else falls back to the drawn preview. */
const HAVE: Record<string, string[] | true> = {
  onyx: true,
  meadow: true,
  blossom: true,
  sky: true,
  gold: true,
  'gold-long-sleeve': true,
  'long-sleeve': ['Black', 'Navy', 'Forest Green', 'White', 'Light Pink', 'Light Blue', 'Sand'],
  hoodie: ['Black', 'Navy', 'Forest Green', 'Sport Grey', 'Light Pink', 'Light Blue', 'Sand'],
  crewneck: ['Black', 'Navy', 'Forest Green', 'Sport Grey', 'Light Pink', 'Light Blue', 'Sand'],
  'youth-hoodie': ['Black', 'Navy', 'Sport Grey', 'Light Pink', 'Carolina Blue'],
  'youth-crewneck': ['Black', 'Navy', 'Sport Grey'],
  'toddler-tee': ['Black', 'Pink', 'Blue', 'White'],
  'baby-one-piece': ['Black', 'Pink', 'Blue', 'White'],
  tote: ['Black', 'Natural'],
  mug: ['White'],
  sticker: ['Black'],
  ornament: ['Black and gold'],
};

export function mockupPhoto(productId: string, color: string | null, side: MockupSide): string | null {
  const have = HAVE[productId];
  if (!have) return null;
  if (have === true) return `/shirts/mockups/${productId}-${side}.webp`;
  if (!color || !have.includes(color)) return null;
  return `/shirts/mockups/${productId}-${slug(color)}-${side}.webp`;
}

/** What the two photos are called under each one. The mug has sides, and the sticker has no back. */
export function mockupLabels(productId: string): readonly [string, string] {
  if (productId === 'mug') return ['Globe side', 'Number side'];
  if (productId === 'sticker') return ['Sticker', 'On a notebook'];
  return ['Front', 'Back'];
}

/** A third photo under the pair, for a detail the front and back miss. */
const DETAIL: Record<string, { file: string; label: string }> = {
  gold: { file: 'gold-sleeve', label: 'Left sleeve' },
  'gold-long-sleeve': { file: 'gold-long-sleeve-sleeve', label: 'Left sleeve' },
};

export function mockupDetail(productId: string): { src: string; label: string } | null {
  const d = DETAIL[productId];
  return d ? { src: `/shirts/mockups/${d.file}.webp`, label: d.label } : null;
}

/** The cream panel the photos sit on. */
export const MOCKUP_PANEL = '#fffdf8';
/** A warm grey for garments too light to see on cream (the white long sleeve). */
export const MOCKUP_PANEL_LIGHT_GARMENT = '#d9d2c5';

/** The panel behind a mockup: cream, or warm grey when the garment itself is near white. */
export function mockupPanel(garmentHex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(garmentHex.trim());
  if (!m) return MOCKUP_PANEL;
  const [r, g, b] = m.slice(1).map(h => parseInt(h, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.85 ? MOCKUP_PANEL_LIGHT_GARMENT : MOCKUP_PANEL;
}
