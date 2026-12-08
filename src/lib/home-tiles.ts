/**
 * The four shop tiles on the home page (2026-12-08).
 *
 * The home page used to say "shirt, $25" and nothing else, while the
 * shop sells hoodies, kids' pieces and gifts. Each tile is one shelf of
 * the shop with a photo, its lowest price, and a link straight to it.
 * Read from the catalog, so a shelf with nothing for sale has no tile
 * and a price change shows here on its own.
 */
import { PRODUCTS, type Product } from './products';
import { mockupPhoto } from './mockups';

export interface HomeTile {
  /** The name track() sends when it is tapped (HOME_SPOTS in shop-funnel.ts). */
  spot: string;
  href: string;
  label: string;
  /** Lowest price on the shelf, in dollars. */
  from: number;
  photo: string | null;
}

const forSale = (p: Product) => p.available;
const plainTee = (p: Product) => p.garment === 'tee' && !p.sleevePrint;
const onShelf = (key: 'drop' | 'gifts' | 'kids') => (p: Product) =>
  p.fulfillment === 'printful' && !plainTee(p) && (p.shelf ?? 'drop') === key;

/** The piece whose photo stands for the shelf, when it is for sale; else the shelf's first. */
function tile(
  spot: string,
  href: string,
  label: string,
  pieces: Product[],
  face: string,
  faceColor?: string,
): HomeTile | null {
  const open = pieces.filter(forSale);
  if (open.length === 0) return null;
  const shown = open.find(p => p.id === face) ?? open[0];
  return {
    spot,
    href,
    label,
    from: Math.min(...open.map(p => p.price)),
    photo: mockupPhoto(
      shown.id,
      shown.id === face && shown.colors.some(c => c.name === faceColor)
        ? (faceColor as string)
        : (shown.colors[0]?.name ?? null),
      'front',
    ),
  };
}

export function homeTiles(): HomeTile[] {
  return [
    tile('tile-tees', '/shirts#tees', 'Tees', PRODUCTS.filter(plainTee), 'sky'),
    tile('tile-drop', '/shirts#shelf-drop', 'Sweatshirts and long sleeves', PRODUCTS.filter(onShelf('drop')), 'crewneck', 'Sand'),
    tile('tile-gifts', '/shirts#shelf-gifts', 'Gifts', PRODUCTS.filter(onShelf('gifts')), 'ornament'),
    tile('tile-kids', '/shirts#shelf-kids', 'For kids', PRODUCTS.filter(onShelf('kids')), 'youth-crewneck'),
  ].filter((t): t is HomeTile => t !== null);
}
