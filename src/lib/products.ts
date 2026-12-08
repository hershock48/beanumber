/**
 * The product catalog. One source of truth for what can be bought,
 * what it costs, which colors and sizes exist, and who makes it.
 *
 * Two fulfillment sources:
 *
 *   inhouse   Kevin's press. Since 2026-12-07 that is only a market
 *             booth sale (the buyer walks off with a tee from the
 *             pile) and a sponsor reordering a shirt with the number
 *             they already hold. Rows land in the admin
 *             shirts-to-ship queue.
 *
 *   printful  Every piece sold on /shirts, tees included. The webhook
 *             assigns the number at order time, posts the order to
 *             Printful with the per-number print file, and Printful
 *             prints and ships. Kevin never touches the garment.
 *             See src/lib/printful/.
 *
 * Checkout (create-cart-checkout) validates every cart line against
 * this file, and prices come from here, never from the client.
 *
 * Kevin turned all 13 Printful pieces on, at the prices below, on
 * 2026-12-07, and moved the four colorway tees to Printful the same
 * day (TEES_VIA_PRINTFUL is on).
 */

import { PRINTFUL_VARIANTS } from './printful/catalog-variants';
import type { FrontDesign, Garment, Ink, SleevePrint } from './printful/print-files';

export type FulfillmentSource = 'inhouse' | 'printful';

export interface ProductColor {
  /** Display name, also the value stored on cart lines and fulfillment rows. */
  name: string;
  /** Swatch for the storefront. */
  hex: string;
  /** Ink color for the print files: white on dark garments, black on light, gold on the Gold Edition. */
  ink: Ink;
  /** Printful catalog variant id per size. Tees carry them even while in-house (TEES_VIA_PRINTFUL). */
  printfulVariants?: Record<string, number>;
}

export interface Product {
  /** URL slug and checkout key. Stored on cart lines as shirtId. */
  id: string;
  /** Display name. For tees this is the colorway; for seasonal pieces the garment. */
  name: string;
  /** What lands in fulfillments.design and on the packing slip. */
  design: string;
  garment: Garment;
  price: number;
  description: string;
  sizes: readonly string[];
  colors: ProductColor[];
  fulfillment: FulfillmentSource;
  /** Printful catalog product id (the garment), for printful products. */
  printfulProductId?: number;
  /**
   * Front print for printful products: 'globe' unless set. The seasonal
   * pieces carry the Christmas ornament for the 2026 season; set them
   * back to 'globe' (or drop the line) after Christmas.
   */
  frontDesign?: FrontDesign;
  /** A left-sleeve print: the Gold Edition tee and long sleeve carry the tagline. */
  sleevePrint?: SleevePrint;
  /** Shown on /shirts. Seasonal pieces stay hidden until Kevin rules on price and colors. */
  available: boolean;
  /**
   * Which /shirts section the card sits in: the drop (default), kids,
   * gifts, or with the tees. 'tees' is a tee that is its own piece (the
   * Gold Edition): it shows as a card under the tee, not on a shelf.
   */
  shelf?: 'drop' | 'kids' | 'gifts' | 'tees';
  /** The small line under the description. Default: adult sizes, unisex. */
  detail?: string;
}

export const ADULT_SIZES = ['S', 'M', 'L', 'XL', '2XL'] as const;
export const YOUTH_SIZES = ['Youth S', 'Youth M', 'Youth L', 'Youth XL'] as const;
const TEE_SIZES = [...ADULT_SIZES, ...YOUTH_SIZES] as const;

const TEE_DESCRIPTION =
  "A heavyweight cotton tee, screen-printed by hand. Every shirt gets a unique number, pressed on after you order. Each is one of a kind. That number belongs to a specific child at our campus in Northern Uganda. Type it into beanumber.org and you'll meet them.";

const SEASONAL_DESCRIPTION =
  'Printed to order with a unique number on the back. That number belongs to a specific child at our campus in Northern Uganda. Type it into beanumber.org and you meet them.';

const PRINTFUL_TEE_DESCRIPTION =
  "A classic cotton tee, printed to order with a unique number on the back. That number belongs to a specific child at our campus in Northern Uganda. Type it into beanumber.org and you'll meet them.";

/**
 * The switch that moves tees to Printful (Kevin, 2026-12-03: every
 * order ships from Printful once the sample checks out). ON since
 * 2026-12-07, on Kevin's word ("everything to printful"). While false,
 * tees are Kevin's in-house queue exactly as before. When true, online
 * tee orders get their number at order time and go to Printful on the
 * Gildan 5000 (adult) and 5000B (youth). Market booth sales stay
 * in-house either way: the buyer walks off with the shirt.
 *
 * Before flipping: sample approved, stocked_numbers holds every number
 * Kevin has printed, PRINTFUL_API_KEY set, and the /shirts photos
 * match the Printful garment colors.
 *
 * The same switch turns on the number lock (src/lib/number-lock.ts:
 * a number not yet out shows a locked page, never its kid) and the
 * "Next shirt out" line on /shirts. That is why stocked_numbers must
 * be complete first: an in-house number missing from it would lock
 * a real buyer out. Migration 0022 (number holds and watches) and the
 * checkout.session.expired event on the Stripe webhook should be in
 * place by then too.
 */
export const TEES_VIA_PRINTFUL = true;

/**
 * Printful color per tee colorway. Meadow has no youth match (5000B has
 * no green), and it is a deeper green than the pastel Kevin pressed:
 * Military Green with white ink, so the swatch below is Printful's.
 */
const TEE_PRINTFUL_COLOR: Record<string, string> = {
  Onyx: 'Black',
  Meadow: 'Military Green',
  Blossom: 'Light Pink',
  Sky: 'Light Blue',
};

/** Printful variant ids for a colorway, adult sizes plus "Youth S" style youth sizes. */
function teeVariants(name: string): Record<string, number> {
  const pfColor = TEE_PRINTFUL_COLOR[name];
  const out: Record<string, number> = { ...(PRINTFUL_VARIANTS.tee.colors[pfColor]?.sizes ?? {}) };
  for (const [size, id] of Object.entries(PRINTFUL_VARIANTS.youthTee.colors[pfColor]?.sizes ?? {})) {
    out[`Youth ${size}`] = id;
  }
  return out;
}

/**
 * The four 2026 tee colorways. Each is its own product card with one
 * fixed color. The Printful variants ride along even while the tees are
 * in-house, so the admin test order can print a tee before the switch.
 */
function tee(id: string, name: string, hex: string, ink: 'white' | 'black'): Product {
  const printfulVariants = teeVariants(name);
  return {
    id,
    name,
    design: 'Number Tee',
    garment: 'tee',
    price: 25,
    description: TEES_VIA_PRINTFUL ? PRINTFUL_TEE_DESCRIPTION : TEE_DESCRIPTION,
    sizes: TEES_VIA_PRINTFUL ? TEE_SIZES.filter(s => s in printfulVariants) : TEE_SIZES,
    colors: [{ name, hex, ink, printfulVariants }],
    fulfillment: TEES_VIA_PRINTFUL ? 'printful' : 'inhouse',
    printfulProductId: PRINTFUL_VARIANTS.tee.productId,
    available: true,
  };
}

/**
 * A Printful garment's colors, in the order `inks` lists them. The
 * first one is the color the shop tile shows, so each piece names a
 * different light color first and the grid is not a wall of black
 * (Kevin, 2026-12-08). A catalog color `inks` leaves out is not sold.
 */
function printfulColors(
  key: keyof typeof PRINTFUL_VARIANTS,
  inks: Record<string, Ink>
): ProductColor[] {
  const entry = PRINTFUL_VARIANTS[key];
  return Object.entries(inks).map(([name, ink]) => {
    const c = entry.colors[name];
    if (!c) throw new Error(`${String(key)}: no Printful color named ${name}`);
    return { name, hex: c.hex, ink, printfulVariants: c.sizes };
  });
}

/**
 * Colors for a Printful product in the shop's names. `rename` turns
 * Printful's size into the shop's ("XS" to "Youth XS"); `only` picks
 * and renames colors (Printful name to shop name).
 */
function printfulColorsAs(
  key: keyof typeof PRINTFUL_VARIANTS,
  colors: Record<string, { ink: Ink; name?: string; hex?: string }>,
  rename: (size: string) => string = s => s
): ProductColor[] {
  const entry = PRINTFUL_VARIANTS[key];
  return Object.entries(colors).map(([pfName, c]) => {
    const pf = entry.colors[pfName];
    if (!pf) throw new Error(`No Printful color ${pfName} on ${String(key)}`);
    const sizes: Record<string, number> = {};
    for (const [size, id] of Object.entries(pf.sizes)) sizes[rename(size)] = id;
    return { name: c.name ?? pfName, hex: c.hex ?? pf.hex, ink: c.ink, printfulVariants: sizes };
  });
}

/** Shop sizes in Printful's order for one product key. */
function printfulSizes(key: keyof typeof PRINTFUL_VARIANTS, rename: (size: string) => string = s => s): string[] {
  const first = Object.values(PRINTFUL_VARIANTS[key].colors)[0];
  return Object.keys(first.sizes).map(rename);
}

const youth = (size: string) => `Youth ${size}`;
const oneSize = () => 'One size';

const SHIPS = 'Printed to order, ships in about two weeks';

const meetLine = 'That number belongs to a specific child at our campus in Northern Uganda. Type it into beanumber.org and you meet them.';

export const PRODUCTS: Product[] = [
  tee('onyx', 'Onyx', '#1a1a1a', 'white'),
  tee('meadow', 'Meadow', '#737a5f', 'white'),
  tee('blossom', 'Blossom', '#e8b4c0', 'black'),
  tee('sky', 'Sky', '#9ec5e8', 'black'),
  {
    // The Gold Edition (2026-12-04): the tee in black with every print in
    // gold, plus "Every Number has a name." on the left sleeve. Printed to
    // order whatever TEES_VIA_PRINTFUL says. Adult sizes only: the youth
    // tee is a different garment with a smaller sleeve.
    // Price OK'd by Kevin 2026-12-07. Lands at about $23 from Printful (Gildan 5000
    // black $9.44, back print $5.95, left sleeve $2.49, US shipping from
    // $4.95). Kevin to confirm. Hidden until he does.
    id: 'gold',
    name: 'Gold Edition',
    design: 'Gold Edition',
    garment: 'tee',
    price: 40,
    description:
      'Our tee in black with every line printed in gold, and "Every Number has a name." down the left sleeve. Printed to order with a unique number on the back. That number belongs to a specific child at our campus in Northern Uganda. Type it into beanumber.org and you meet them.',
    sizes: ADULT_SIZES,
    colors: [{ name: 'Black', hex: '#141313', ink: 'gold', printfulVariants: PRINTFUL_VARIANTS.tee.colors.Black.sizes }],
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.tee.productId,
    sleevePrint: 'tagline',
    // With the tees, not the warm pieces (Kevin, 2026-12-08).
    shelf: 'tees',
    available: true,
  },
  {
    // The Gold Edition long sleeve (Kevin, 2026-12-07): the Gold Edition
    // on the Gildan 2400. Black, every print in gold, the plain globe on
    // the front like the tee (not the drop's ornament globe), and the
    // tagline on the left sleeve.
    // Price OK'd by Kevin 2026-12-07. Lands at about $32 from Printful (base $15.09,
    // back print $5.95, left sleeve $5.95, US shipping from $4.95; 2XL
    // $2 more). Kevin to confirm. Hidden until he does.
    id: 'gold-long-sleeve',
    name: 'Gold Edition long sleeve',
    design: 'Gold Edition Long Sleeve',
    garment: 'long-sleeve',
    price: 50,
    description:
      'Our long sleeve in black with every line printed in gold, and "Every Number has a name." on the left sleeve. Printed to order with a unique number on the back. That number belongs to a specific child at our campus in Northern Uganda. Type it into beanumber.org and you meet them.',
    sizes: ADULT_SIZES,
    colors: [{ name: 'Black', hex: PRINTFUL_VARIANTS.longSleeve.colors.Black.hex, ink: 'gold', printfulVariants: PRINTFUL_VARIANTS.longSleeve.colors.Black.sizes }],
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.longSleeve.productId,
    sleevePrint: 'tagline',
    available: true,
  },
  {
    id: 'long-sleeve',
    name: 'Long sleeve',
    design: 'Long Sleeve',
    garment: 'long-sleeve',
    // Gildan 2400 (switched from the Bella+Canvas 3501 on 2026-12-03).
    // Price OK'd by Kevin 2026-12-07. Lands at about $26 from Printful (base $15.09,
    // back print $5.95, US shipping from $4.95). Kevin to confirm.
    price: 38,
    description: SEASONAL_DESCRIPTION,
    sizes: ADULT_SIZES,
    colors: printfulColors('longSleeve', {
      'Light Pink': 'black',
      Black: 'white',
      Navy: 'white',
      'Forest Green': 'white',
      White: 'black',
      'Light Blue': 'black',
      Sand: 'black',
    }),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.longSleeve.productId,
    frontDesign: 'ornament',
    available: true,
  },
  {
    id: 'hoodie',
    name: 'Hoodie',
    design: 'Hoodie',
    garment: 'hoodie',
    // Price OK'd by Kevin 2026-12-07. Lands at about $36 from Printful (base $22.63,
    // back print $5.95, US shipping $7.19). Kevin to confirm.
    price: 50,
    description: SEASONAL_DESCRIPTION,
    sizes: ADULT_SIZES,
    colors: printfulColors('hoodie', {
      Sand: 'black',
      Black: 'white',
      Navy: 'white',
      'Sport Grey': 'black',
      'Forest Green': 'white',
      'Light Pink': 'black',
      'Light Blue': 'black',
    }),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.hoodie.productId,
    frontDesign: 'ornament',
    available: true,
  },
  {
    // Crewneck sweatshirt (2026-12-04), Gildan 18000 in the hoodie's colors.
    // Price OK'd by Kevin 2026-12-07. Lands at about $32 from Printful (base $19.17,
    // back print $5.95, US shipping about $7). Kevin to confirm. Hidden
    // until he does and the Printful mockups are made.
    id: 'crewneck',
    name: 'Crewneck',
    design: 'Crewneck',
    garment: 'crewneck',
    price: 45,
    description: SEASONAL_DESCRIPTION,
    sizes: ADULT_SIZES,
    colors: printfulColors('crewneck', {
      'Light Blue': 'black',
      Black: 'white',
      Navy: 'white',
      'Forest Green': 'white',
      'Sport Grey': 'black',
      'Light Pink': 'black',
      Sand: 'black',
    }),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.crewneck.productId,
    frontDesign: 'ornament',
    available: true,
  },

  // ── Kids (2026-12-04) ─────────────────────────────────────────
  // Prices set by Kevin 2026-12-07 (were 42, 38, 28, 28, which left $2 to $7). Printful base plus the $5.95 back
  // print plus US shipping from about $5 to $8 each, before the
  // donation. Hidden until he turns them on.
  {
    // Gildan 18500B: lands at about $34 (base $19.72, back $5.95, shipping $8.29).
    id: 'youth-hoodie',
    name: 'Youth hoodie',
    design: 'Youth Hoodie',
    garment: 'youth-hoodie',
    price: 45,
    description: SEASONAL_DESCRIPTION,
    sizes: printfulSizes('youthHoodie', youth),
    colors: printfulColorsAs(
      'youthHoodie',
      {
        Black: { ink: 'white' },
        Navy: { ink: 'white' },
        'Sport Grey': { ink: 'black' },
        'Light Pink': { ink: 'black' },
        'Carolina Blue': { ink: 'black' },
      },
      youth
    ),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.youthHoodie.productId,
    frontDesign: 'ornament',
    shelf: 'kids',
    detail: `Youth XS to XL · ${SHIPS}`,
    available: true,
  },
  {
    // Gildan 18000B: lands at about $31 (base $17.64, back $5.95, shipping about $7).
    id: 'youth-crewneck',
    name: 'Youth crewneck',
    design: 'Youth Crewneck',
    garment: 'youth-crewneck',
    price: 40,
    description: SEASONAL_DESCRIPTION,
    sizes: printfulSizes('youthCrewneck', youth),
    colors: printfulColorsAs(
      'youthCrewneck',
      { Black: { ink: 'white' }, Navy: { ink: 'white' }, 'Sport Grey': { ink: 'black' } },
      youth
    ),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.youthCrewneck.productId,
    frontDesign: 'ornament',
    shelf: 'kids',
    detail: `Youth XS to XL · ${SHIPS}`,
    available: true,
  },
  {
    // Bella+Canvas 3001T: lands at about $24 (base $13.00, back $5.95, shipping about $5).
    id: 'toddler-tee',
    name: 'Toddler tee',
    design: 'Toddler Tee',
    garment: 'toddler-tee',
    price: 30,
    description: `A soft little tee, printed to order with a unique number on the back. ${meetLine}`,
    sizes: printfulSizes('toddlerTee'),
    colors: printfulColorsAs('toddlerTee', {
      Black: { ink: 'white' },
      Pink: { ink: 'black' },
      'Heather Columbia Blue': { ink: 'black', name: 'Blue' },
      White: { ink: 'black' },
    }),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.toddlerTee.productId,
    shelf: 'kids',
    detail: `2T to 5T · ${SHIPS}`,
    available: true,
  },
  {
    // Bella+Canvas 100B: lands at about $25 (base $13.79, back $5.95, shipping about $5).
    id: 'baby-one-piece',
    name: 'Baby one-piece',
    design: 'Baby One-Piece',
    garment: 'baby-bodysuit',
    price: 30,
    description: `A short-sleeve one-piece, printed to order with a unique number on the back. ${meetLine}`,
    sizes: printfulSizes('babyBodysuit'),
    colors: printfulColorsAs('babyBodysuit', {
      Black: { ink: 'white' },
      Pink: { ink: 'black' },
      'Heather Columbia Blue': { ink: 'black', name: 'Blue' },
      White: { ink: 'black' },
    }),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.babyBodysuit.productId,
    shelf: 'kids',
    detail: `3 to 18 months · ${SHIPS}`,
    available: true,
  },

  // ── Gifts (2026-12-04) ────────────────────────────────────────
  // Each carries its own number, like every piece, except a sticker
  // bought with another piece: that one carries the piece's number
  // (src/lib/shared-numbers.ts). Prices OK'd by Kevin 2026-12-07.
  // Every cart line ships as its own Printful order, so each pays its
  // own shipping: a sticker or mug added to a hoodie order does not
  // ride in the hoodie's box. Kevin to set prices with that in mind.
  {
    // Metal Christmas Ornament, Round: lands at about $10 (base $4.61, shipping about $5).
    id: 'ornament',
    name: 'Ornament',
    design: 'Ornament',
    garment: 'ornament',
    price: 20,
    description: `A round metal ornament, black with the globe in gold. The back reads "Every Number has a name." over its own number. ${meetLine}`,
    sizes: printfulSizes('ornament', oneSize),
    colors: printfulColorsAs('ornament', { 'White aluminum': { ink: 'gold', name: 'Black and gold', hex: '#0d0d0d' } }, oneSize),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.ornament.productId,
    shelf: 'gifts',
    detail: `Round, metal, ready to hang · ${SHIPS}`,
    available: true,
  },
  {
    // Econscious EC8000: lands at about $27 (base $15.87, back $5.95, shipping about $5).
    id: 'tote',
    name: 'Tote',
    design: 'Tote',
    garment: 'tote',
    price: 35,
    description: `An organic cotton tote with the globe on the front and the back of our tee on the back, number and all. ${meetLine}`,
    sizes: printfulSizes('tote', oneSize),
    colors: printfulColorsAs('tote', { Black: { ink: 'white' }, Oyster: { ink: 'black', name: 'Natural' } }, oneSize),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.tote.productId,
    shelf: 'gifts',
    detail: `Organic cotton · ${SHIPS}`,
    available: true,
  },
  {
    // White Glossy Mug 11oz: lands at about $14 (base $6.07, shipping about $8).
    id: 'mug',
    name: 'Mug',
    design: 'Mug',
    garment: 'mug',
    price: 22,
    description: `An 11 oz white mug with the globe on one side and the back of our tee on the other, number and all. ${meetLine}`,
    sizes: printfulSizes('mug'),
    colors: printfulColorsAs('mug', { White: { ink: 'black' } }),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.mug.productId,
    shelf: 'gifts',
    detail: `11 oz, dishwasher and microwave safe · ${SHIPS}`,
    available: true,
  },
  {
    // Kiss-Cut Sticker 3x3: lands at about $6 (base $2.34, shipping about $4).
    id: 'sticker',
    name: 'Sticker',
    design: 'Sticker',
    garment: 'sticker',
    price: 8,
    description: `A 3 inch sticker with the globe and a number. Bought with another piece, it carries that piece's number. ${meetLine}`,
    sizes: printfulSizes('sticker', () => '3 in'),
    colors: printfulColorsAs('sticker', { White: { ink: 'white', name: 'Black', hex: '#0d0d0d' } }, () => '3 in'),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.sticker.productId,
    shelf: 'gifts',
    detail: `3 x 3 in · ${SHIPS}`,
    available: true,
  },
];

/**
 * Where the piece carries its number, as the copy says it: "on the
 * side" of the mug, "on it" for the sticker, "on the back" for the rest.
 */
export function numberPlaceOf(p: Pick<Product, 'garment'> | null | undefined): string {
  if (p?.garment === 'mug') return 'on the side';
  if (p?.garment === 'sticker') return 'on it';
  return 'on the back';
}

export function getProduct(id: string): Product | null {
  return PRODUCTS.find(p => p.id === id) ?? null;
}

export function getProductColor(product: Product, colorName: string): ProductColor | null {
  return product.colors.find(c => c.name === colorName) ?? null;
}

/** True when the id, color and size all exist on one product. */
export function isValidSelection(id: string, color: string, size: string): boolean {
  const p = getProduct(id);
  if (!p) return false;
  if (!p.sizes.includes(size)) return false;
  return !!getProductColor(p, color);
}

/**
 * True when a customer may buy this selection: it exists and the product
 * is available. Checkout uses this, so a hidden product (the seasonal
 * pieces before launch) cannot be bought by posting its id directly.
 * The admin test-order route uses isValidSelection so hidden pieces can
 * still be test-ordered.
 */
export function isPurchasable(id: string, color: string, size: string): boolean {
  return isValidSelection(id, color, size) && getProduct(id)?.available === true;
}

/** Products the storefront should show right now. */
export function availableProducts(): Product[] {
  return PRODUCTS.filter(p => p.available);
}

/** Printful variant id for a color and size, or null when not a Printful product. */
export function printfulVariantId(product: Product, color: string, size: string): number | null {
  const c = getProductColor(product, color);
  const id = c?.printfulVariants?.[size];
  return typeof id === 'number' ? id : null;
}
