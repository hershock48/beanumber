/**
 * The product list for the Facebook and Instagram shop (2026-12-17).
 *
 * Meta reads two things from this site:
 *
 *   /feeds/meta-products.csv   every piece, color and size, fetched on a
 *                              schedule set in Commerce Manager.
 *   /shirts?products=id:qty    where a shopper lands to pay. Meta ended
 *                              its own checkout in September 2025, so
 *                              the sale happens here, where the buyer
 *                              still gets a number and is asked about
 *                              the $25 a month.
 *
 * Both are read from the catalog (src/lib/products.ts). A price change,
 * a new color or a piece switched off reaches the shop on the next fetch.
 *
 * The id of one piece is product_color_size ("hoodie_navy_l"). Meta
 * keeps its history and its reviews under that id, so do not change how
 * it is built once the shop is live.
 *
 * Field rules: developers.facebook.com/docs/commerce-platform/catalog/fields
 * Checkout link: .../commerce-platform/setup-checkout-url
 */

import { MAX_CART_ITEMS } from './gift-ideas';
import { mockupDetail, mockupPhoto } from './mockups';
import { PRODUCTS, isPurchasable, type Product, type ProductColor } from './products';

const SITE = 'https://www.beanumber.org';

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Meta's id for one piece in one color and size. No comma or colon: the checkout link splits on them. */
export function catalogId(productId: string, color: string, size: string): string {
  return [productId, slug(color), slug(size)].join('_');
}

export interface CatalogPick {
  product: Product;
  color: ProductColor;
  size: string;
}

/** Every piece, color and size on sale today. */
export function catalogPicks(products: Product[] = PRODUCTS): CatalogPick[] {
  return products
    .filter(p => p.available)
    .flatMap(product =>
      product.colors.flatMap(color =>
        product.sizes
          // A size Printful does not make in this color is not for sale.
          .filter(size => product.fulfillment !== 'printful' || typeof color.printfulVariants?.[size] === 'number')
          .map(size => ({ product, color, size }))
      )
    );
}

/** The piece an id names, or null when it is not for sale. */
export function pickFromCatalogId(id: string | null | undefined): CatalogPick | null {
  if (!id) return null;
  const wanted = id.trim().toLowerCase();
  const pick = catalogPicks().find(p => catalogId(p.product.id, p.color.name, p.size) === wanted);
  return pick && isPurchasable(pick.product.id, pick.color.name, pick.size) ? pick : null;
}

export interface CatalogCart {
  picks: CatalogPick[];
  /** Something in the link is not for sale. */
  missing: boolean;
  /** The link asked for more pieces than one order takes. */
  trimmed: boolean;
}

/** Reads the products=id:qty,id:qty part of Meta's checkout link. Never throws: anyone can type a link. */
export function cartFromCheckoutLink(value: string | null | undefined): CatalogCart {
  const out: CatalogCart = { picks: [], missing: false, trimmed: false };
  // More entries than any cart can hold is not a link Meta made.
  for (const entry of (value ?? '').split(',').slice(0, 50)) {
    if (!entry.trim()) continue;
    const [id, qtyText] = entry.split(':');
    const pick = pickFromCatalogId(id);
    if (!pick) {
      out.missing = true;
      continue;
    }
    const qty = qtyText === undefined ? 1 : Number(qtyText);
    if (!Number.isInteger(qty) || qty < 1) continue;
    const room = MAX_CART_ITEMS - out.picks.length;
    if (qty > room) out.trimmed = true;
    for (let i = 0; i < Math.min(qty, room); i++) out.picks.push(pick);
  }
  return out;
}

/** The page for one piece, opened on its color and size. */
export function pieceLink(pick: CatalogPick): string {
  const id = catalogId(pick.product.id, pick.color.name, pick.size);
  return `${SITE}/shirts?item=${id}#${pick.product.id}`;
}

// ── Photos ──────────────────────────────────────────────────────
// Meta takes JPEG or PNG and the shop's photos are WebP with a clear
// background, so /feeds/photos/[file] serves each as a JPEG on the same
// panel color the shop page uses.

export interface FeedPhoto {
  /** "hoodie-navy-front.jpg" */
  file: string;
  /** The WebP under public/. */
  source: string;
  /** The garment's color, which picks the panel. */
  hex: string;
}

function photosFor(product: Product, color: ProductColor): FeedPhoto[] {
  return [
    mockupPhoto(product.id, color.name, 'front'),
    mockupPhoto(product.id, color.name, 'back'),
    mockupDetail(product.id)?.src ?? null,
  ]
    .filter((src): src is string => src !== null)
    .map(source => ({
      file: source.split('/').pop()!.replace(/\.webp$/, '.jpg'),
      source,
      hex: color.hex,
    }));
}

/** Every photo the product list points at. */
export function feedPhotos(): FeedPhoto[] {
  const byFile = new Map<string, FeedPhoto>();
  for (const { product, color } of catalogPicks()) {
    for (const photo of photosFor(product, color)) byFile.set(photo.file, photo);
  }
  return [...byFile.values()];
}

// ── The list ────────────────────────────────────────────────────

const TOPS = 'Apparel & Accessories > Clothing > Shirts & Tops';
const BABY = 'Apparel & Accessories > Clothing > Baby & Toddler Clothing';

const CATEGORY: Record<Product['garment'], string> = {
  tee: TOPS,
  'long-sleeve': TOPS,
  hoodie: TOPS,
  crewneck: TOPS,
  'youth-hoodie': TOPS,
  'youth-crewneck': TOPS,
  'toddler-tee': `${BABY} > Baby & Toddler Tops`,
  'baby-bodysuit': `${BABY} > Baby One-Pieces`,
  tote: 'Luggage & Bags > Shopping Totes',
  mug: 'Home & Garden > Kitchen & Dining > Tableware > Drinkware > Mugs',
  ornament: 'Home & Garden > Decor > Seasonal & Holiday Decorations > Holiday Ornaments',
  sticker:
    'Arts & Entertainment > Hobbies & Creative Arts > Arts & Crafts > Art & Crafting Materials > Embellishments & Trims > Decorative Stickers',
};

const isClothing = (p: Product) => CATEGORY[p.garment].startsWith('Apparel');

function ageGroup(p: Product, size: string): string {
  if (p.garment === 'baby-bodysuit') return 'infant';
  if (p.garment === 'toddler-tee') return 'toddler';
  return size.startsWith('Youth') ? 'kids' : 'adult';
}

/** The four colorway tees are one shirt in four colors, so Meta shows them as one. */
const isColorwayTee = (p: Product) => p.garment === 'tee' && !p.sleevePrint;

function title({ product: p, color }: CatalogPick): string {
  if (isColorwayTee(p)) return `Be A Number Tee in ${color.name}`;
  if (p.id === 'gold') return 'Be A Number Gold Edition Tee';
  return `Be A Number ${p.name}${p.colors.length > 1 ? ` in ${color.name}` : ''}`;
}

/** Meta wants no web address in the words. */
const description = (p: Product) => p.description.replaceAll('into beanumber.org', 'into our website');

export function catalogRow(pick: CatalogPick): Record<string, string> {
  const { product: p, color, size } = pick;
  const [main, ...more] = photosFor(p, color).map(photo => `${SITE}/feeds/photos/${photo.file}`);
  const clothing = isClothing(p);
  return {
    id: catalogId(p.id, color.name, size),
    title: title(pick),
    description: description(p),
    availability: 'in stock',
    condition: 'new',
    price: `${p.price.toFixed(2)} USD`,
    link: pieceLink(pick),
    image_link: main ?? '',
    additional_image_link: more.join(','),
    brand: 'Be A Number',
    google_product_category: CATEGORY[p.garment],
    item_group_id: isColorwayTee(p) ? 'group-tee' : `group-${p.id}`,
    color: color.name,
    size,
    gender: clothing ? 'unisex' : '',
    age_group: clothing ? ageGroup(p, size) : '',
  };
}

const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

/** The whole list as a CSV file. */
export function catalogCsv(): string {
  const rows = catalogPicks().map(catalogRow);
  if (rows.length === 0) throw new Error('The shop has nothing for sale');
  const fields = Object.keys(rows[0]);
  return [fields, ...rows.map(r => fields.map(f => r[f]))].map(r => r.map(cell).join(',')).join('\n') + '\n';
}
