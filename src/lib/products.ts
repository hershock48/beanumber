/**
 * The product catalog. One source of truth for what can be bought,
 * what it costs, which colors and sizes exist, and who makes it.
 *
 * Two fulfillment sources:
 *
 *   inhouse   The 2026 tees. Kevin screen-prints and ships from the
 *             stockpile; the number is pressed on before shipping and
 *             is not known at purchase. Rows land in the admin
 *             shirts-to-ship queue.
 *
 *   printful  The seasonal line (long sleeve, hoodie). The webhook
 *             assigns the number at order time, posts the order to
 *             Printful with the per-number print file, and Printful
 *             prints and ships. Kevin never touches the garment.
 *             See src/lib/printful/.
 *
 * Checkout (create-cart-checkout) validates every cart line against
 * this file, and prices come from here, never from the client.
 *
 * PLACEHOLDER decisions, flagged for Kevin (2026-09-14): the seasonal
 * prices, the color list, and `available` on both seasonal pieces.
 * They ship hidden (available: false) until he rules.
 */

import { PRINTFUL_VARIANTS } from './printful/catalog-variants';
import type { FrontDesign, Ink, SleevePrint } from './printful/print-files';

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
  garment: 'tee' | 'long-sleeve' | 'hoodie' | 'crewneck';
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
  /** A left-sleeve print (tees only): the Gold Edition carries the tagline. */
  sleevePrint?: SleevePrint;
  /** Shown on /shirts. Seasonal pieces stay hidden until Kevin rules on price and colors. */
  available: boolean;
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
 * order ships from Printful once the sample checks out). While false,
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
export const TEES_VIA_PRINTFUL = false;

/** Printful color per tee colorway. Meadow has no youth match (5000B has no green). */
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

function printfulColors(
  key: keyof typeof PRINTFUL_VARIANTS,
  inks: Record<string, Ink>
): ProductColor[] {
  const entry = PRINTFUL_VARIANTS[key];
  return Object.entries(entry.colors).map(([name, c]) => ({
    name,
    hex: c.hex,
    ink: inks[name] ?? 'white',
    printfulVariants: c.sizes,
  }));
}

export const PRODUCTS: Product[] = [
  tee('onyx', 'Onyx', '#1a1a1a', 'white'),
  tee('meadow', 'Meadow', '#5f7a4a', 'white'),
  tee('blossom', 'Blossom', '#e8b4c0', 'black'),
  tee('sky', 'Sky', '#9ec5e8', 'black'),
  {
    // The Gold Edition (2026-12-04): the tee in black with every print in
    // gold, plus "Every Number has a name." on the left sleeve. Printed to
    // order whatever TEES_VIA_PRINTFUL says. Adult sizes only: the youth
    // tee is a different garment with a smaller sleeve.
    // PLACEHOLDER price: lands at about $23 from Printful (Gildan 5000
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
    available: false,
  },
  {
    id: 'long-sleeve',
    name: 'Long sleeve',
    design: 'Long Sleeve',
    garment: 'long-sleeve',
    // Gildan 2400 (switched from the Bella+Canvas 3501 on 2026-12-03).
    // PLACEHOLDER price: lands at about $26 from Printful (base $15.09,
    // back print $5.95, US shipping from $4.95). Kevin to confirm.
    price: 38,
    description: SEASONAL_DESCRIPTION,
    sizes: ADULT_SIZES,
    colors: printfulColors('longSleeve', {
      Black: 'white',
      Navy: 'white',
      'Forest Green': 'white',
      White: 'black',
    }),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.longSleeve.productId,
    frontDesign: 'ornament',
    available: false,
  },
  {
    id: 'hoodie',
    name: 'Hoodie',
    design: 'Hoodie',
    garment: 'hoodie',
    // PLACEHOLDER price: lands at about $36 from Printful (base $22.63,
    // back print $5.95, US shipping $7.19). Kevin to confirm.
    price: 50,
    description: SEASONAL_DESCRIPTION,
    sizes: ADULT_SIZES,
    colors: printfulColors('hoodie', {
      Black: 'white',
      Navy: 'white',
      'Sport Grey': 'black',
      'Forest Green': 'white',
    }),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.hoodie.productId,
    frontDesign: 'ornament',
    available: false,
  },
  {
    // Crewneck sweatshirt (2026-12-04), Gildan 18000 in the hoodie's colors.
    // PLACEHOLDER price: lands at about $32 from Printful (base $19.17,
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
      Black: 'white',
      Navy: 'white',
      'Forest Green': 'white',
      'Sport Grey': 'black',
    }),
    fulfillment: 'printful',
    printfulProductId: PRINTFUL_VARIANTS.crewneck.productId,
    frontDesign: 'ornament',
    available: false,
  },
];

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
