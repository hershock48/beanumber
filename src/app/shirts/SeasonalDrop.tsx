'use client';

/**
 * The Printful line on /shirts: the pieces Printful prints and ships.
 * Reads the catalog (src/lib/products.ts) and shows every available
 * Printful product as a small tile on one of three shelves: the drop,
 * gifts, and kids (Product.shelf).
 *
 * Why tiles (2026-12-07): with all 13 pieces on, one full card per
 * piece made the page about 24 phone screens long, and the mug sat at
 * the bottom of it. A tile is a photo, a name, a price and the colors.
 * Tapping one opens the piece over the page (PieceDetail in a dialog)
 * with both photos, the color and size pickers, and the same buy
 * buttons the tee uses (BuyButtons). Pieces with nothing to pick (the
 * mug, the ornament, the sticker) can be added straight from the tile.
 *
 * The open piece lives in the address bar (/shirts#hoodie), so a link
 * can open one and the Back button closes it.
 *
 * A shelf with no available product renders nothing, so each can ship
 * dark and light up when Kevin flips a product on.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useCart } from '@/components/CartContext';
import { PRODUCTS, numberPlaceOf, type Product } from '@/lib/products';
import { pickFromCatalogId } from '@/lib/social-catalog';
import { mockupDetail, mockupLabels, mockupPanel, mockupPhoto } from '@/lib/mockups';
import Image from 'next/image';
import { BuyButtons, ShippingNote } from './BuyButtons';
import { pieceName } from '@/lib/printful/shipped-email';
import { ArriveBy } from '@/components/ArriveBy';

const LORA = { fontFamily: 'var(--font-lora), serif' } as const;

/** Nothing to pick: one color and one size. The tile can add it. */
function noChoice(product: Product) {
  return product.colors.length === 1 && product.sizes.length === 1;
}

/** The piece in full: photos, pickers and buy buttons. Shown in the dialog. */
function PieceDetail({ product, onAdded }: { product: Product; onAdded: () => void }) {
  // A link from the Facebook or Instagram shop names the color and size
  // it showed (/shirts?item=hoodie_navy_l#hoodie). Only for that piece:
  // the address keeps the name while the shopper opens others. This
  // renders only once a piece is open, so the address is there to read.
  const [linked] = useState(() => {
    const pick = pickFromCatalogId(new URLSearchParams(window.location.search).get('item'));
    return pick?.product.id === product.id ? pick : null;
  });
  const [color, setColor] = useState(linked?.color ?? product.colors[0]);
  // One-size pieces (the tote, mug, ornament, sticker) need no pick.
  const oneSize = product.sizes.length === 1;
  const [size, setSize] = useState<string | null>(oneSize ? product.sizes[0] : linked?.size ?? null);
  const [error, setError] = useState<string | null>(null);
  const { addItem } = useCart();

  function add(continueMonthly: boolean) {
    if (!size) {
      setError('Please select a size.');
      return;
    }
    setError(null);
    addItem({
      shirtId: product.id,
      shirtName: product.name,
      color: color.name,
      size,
      continueMonthly,
      price: product.price,
    });
    // The cart opens on its own. Two layers at once would bury it.
    onAdded();
  }

  // White and gold ink both go on dark garments.
  const dark = color.ink !== 'black';
  const front = mockupPhoto(product.id, color.name, 'front');
  const back = mockupPhoto(product.id, color.name, 'back');
  // The Gold Edition's sleeve line, up close.
  const detail = mockupDetail(product.id);

  return (
    <div className="grid md:grid-cols-2 gap-5 md:gap-10 items-start">
      {/* Printful mockups of the picked color, front and back. A color
          without photos falls back to a swatch with the number stamp. */}
      <div>
        {front && back ? (
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            {([[mockupLabels(product.id)[0], front], [mockupLabels(product.id)[1], back]] as const).map(([label, src]) => (
              <div
                key={label}
                className="p-2 sm:p-3 flex flex-col items-center border border-[#e8e0d4]"
                style={{ backgroundColor: mockupPanel(color.hex) }}
              >
                <Image
                  src={src}
                  alt={`${product.name} in ${color.name}, ${label.toLowerCase()}`}
                  width={900}
                  height={900}
                  sizes="(min-width: 768px) 25vw, 50vw"
                  // Fetched the moment the piece opens: a shopper who tapped a tile is waiting on these.
                  loading="eager"
                  className="w-full h-auto select-none"
                />
                <p className="text-[11px] text-[#999] mt-2 font-bold uppercase tracking-wider">{label}</p>
              </div>
            ))}
            {detail && (
              <div
                className="col-span-2 p-2 sm:p-3 flex flex-col items-center border border-[#e8e0d4]"
                style={{ backgroundColor: mockupPanel(color.hex) }}
              >
                <Image
                  src={detail.src}
                  alt={`${product.name} in ${color.name}, ${detail.label.toLowerCase()}`}
                  width={900}
                  height={900}
                  sizes="(min-width: 768px) 50vw, 100vw"
                  loading="eager"
                  className="w-full h-auto select-none"
                />
                <p className="text-[11px] text-[#999] mt-2 font-bold uppercase tracking-wider">{detail.label}</p>
              </div>
            )}
          </div>
        ) : (
          <div
            className="aspect-[4/5] w-full flex flex-col items-center justify-center border transition-colors duration-300"
            style={{ backgroundColor: color.hex, borderColor: dark ? '#333' : '#e8e0d4' }}
          >
            <p
              className="text-[11px] uppercase tracking-[0.3em] mb-2"
              style={{ color: dark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)' }}
            >
              Order #
            </p>
            <p
              className="text-5xl font-bold tracking-[0.15em]"
              style={{ fontFamily: '"Courier New", ui-monospace, monospace', color: dark ? '#fff' : '#0d0d0d' }}
            >
              0047
            </p>
            <p className="text-xs mt-4" style={{ color: dark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)' }}>
              {product.name} · {color.name}
            </p>
          </div>
        )}
        <p className="text-xs text-[#999] mt-2 text-center">
          {product.garment === 'sticker'
            ? `Sample shown. Every sticker is printed with a number ${numberPlaceOf(product)}.`
            : `Sample shown. Every piece is printed with its own number ${numberPlaceOf(product)}.`}
        </p>
      </div>

      {/* The pickers and the buy buttons come before the long words, so
          on a phone the buttons are one short scroll from the photos. */}
      <div>
        <ShippingNote />

        {product.colors.length > 1 && (
          <>
            <p className="text-xs text-[#999] uppercase tracking-wider font-bold mb-2">Color</p>
            <div className="flex gap-2 flex-wrap mb-5">
              {product.colors.map(c => (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={c.name}
                  aria-pressed={color.name === c.name}
                  title={c.name}
                  className={`w-11 h-11 border-2 transition-all cursor-pointer ${
                    color.name === c.name ? 'border-[#0d0d0d] scale-110' : 'border-[#e8e0d4] hover:border-[#999]'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
              <span className="self-center text-xs text-[#666] ml-1">{color.name}</span>
            </div>
          </>
        )}

        {!oneSize && (
          <>
            <p className="text-xs text-[#999] uppercase tracking-wider font-bold mb-2">Size</p>
            <div className="flex gap-2 flex-wrap mb-4">
              {product.sizes.map(s => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSize(s);
                    setError(null);
                  }}
                  aria-pressed={size === s}
                  className={`min-w-12 px-3 h-11 text-sm font-semibold border transition-all cursor-pointer ${
                    size === s ? 'bg-[#0d0d0d] text-white border-[#0d0d0d]' : 'bg-white text-[#555] border-[#e8e0d4] hover:border-[#999]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </>
        )}

        {error && <p role="alert" className="text-sm text-red-600 mb-3">{error}</p>}

        <BuyButtons
          // The short name ("Long sleeve", not "Gold Edition long sleeve"): the
          // title already says which one, and the long one wraps to three lines.
          label={pieceName(product.id).replace(/^./, c => c.toUpperCase())}
          price={product.price}
          onAdd={add}
          justAdded={false}
          addOnly={product.shelf === 'gifts'}
        />
        <ArriveBy className="mt-3 text-xs text-[#0d0d0d] leading-snug" />

        <p className="text-sm text-[#666] leading-relaxed mt-6 mb-2">{product.description}</p>
        <p className="text-xs text-[#888]">{product.detail ?? 'Adult S to 2XL · Unisex · Printed to order, ships in about two weeks'}</p>
      </div>
    </div>
  );
}

/** What sets a tee-section piece apart from the tee above it, in one line. */
const TEE_EXTRA_LINES: Record<string, string> = {
  gold: 'The tee in black with every line printed in gold, and “Every Number has a name.” down the left sleeve.',
};

/**
 * A tee that is its own piece (the Gold Edition), as one wide card under
 * the tee. It opens the same dialog a shelf tile does.
 */
function TeeExtra({ product, onOpen }: { product: Product; onOpen: (id: string) => void }) {
  const color = product.colors[0];
  const front = mockupPhoto(product.id, color.name, 'front');
  const line = TEE_EXTRA_LINES[product.id];
  return (
    <li id={product.id} className="scroll-mt-24">
      <button
        type="button"
        onClick={() => onOpen(product.id)}
        aria-haspopup="dialog"
        className="group w-full text-left cursor-pointer flex items-stretch gap-4 sm:gap-6 border border-[#e8e0d4] bg-[#fffdf8] hover:border-[#0d0d0d] transition-colors"
      >
        <span
          className="relative block shrink-0 w-28 sm:w-40 aspect-square"
          style={{ backgroundColor: front ? mockupPanel(color.hex) : color.hex }}
        >
          {front && (
            <Image
              src={front}
              alt={`${product.name} in ${color.name}`}
              fill
              sizes="160px"
              className="object-contain p-1.5 sm:p-2 select-none"
            />
          )}
        </span>
        <span className="flex flex-col justify-center py-3 pr-4 min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-[0.25em] text-[#8a6a1a]">Also a tee</span>
          <span className="mt-1 text-lg sm:text-xl text-[#0d0d0d] leading-snug" style={{ ...LORA, fontWeight: 600 }}>
            <span className="group-hover:underline">{product.name}</span>{' '}
            <span className="text-[#8a6a1a]" style={{ fontWeight: 700 }}>${product.price}</span>
          </span>
          {line && <span className="mt-1 text-sm text-[#666] leading-snug">{line}</span>}
          <span className="mt-2 text-xs font-bold uppercase tracking-wider text-[#0d0d0d]">
            Pick a size <span aria-hidden>&rarr;</span>
          </span>
        </span>
      </button>
    </li>
  );
}

/** One piece on a shelf: photo, name, price, colors, and one button. */
function PieceTile({ product, onOpen }: { product: Product; onOpen: (id: string) => void }) {
  const { addItem } = useCart();
  const [justAdded, setJustAdded] = useState(false);
  const color = product.colors[0];
  const front = mockupPhoto(product.id, color.name, 'front');
  const back = mockupPhoto(product.id, color.name, 'back');
  const direct = noChoice(product);
  const dark = color.ink !== 'black';

  function addNow() {
    addItem({
      shirtId: product.id,
      shirtName: product.name,
      color: color.name,
      size: product.sizes[0],
      continueMonthly: false,
      price: product.price,
    });
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1500);
  }

  const pick = product.sizes.length > 1 ? 'Pick a size' : 'Pick a color';

  return (
    <li id={product.id} className="scroll-mt-24 flex flex-col">
      <button
        type="button"
        onClick={() => onOpen(product.id)}
        aria-haspopup="dialog"
        className="group text-left cursor-pointer flex flex-col flex-1"
      >
        <span
          className="relative block aspect-square w-full border border-[#e8e0d4] overflow-hidden"
          style={{ backgroundColor: front ? mockupPanel(color.hex) : color.hex }}
        >
          {front ? (
            <>
              <Image
                src={front}
                alt={`${product.name} in ${color.name}`}
                fill
                sizes="(min-width: 1024px) 23vw, (min-width: 768px) 31vw, 46vw"
                className="object-contain p-1.5 sm:p-3 select-none"
              />
              {/* A mouse sees the other side on hover. A phone sees both in the dialog. */}
              {back && (
                <Image
                  src={back}
                  alt=""
                  fill
                  sizes="(min-width: 1024px) 23vw, (min-width: 768px) 31vw, 46vw"
                  className="hidden [@media(hover:hover)]:block object-contain p-1.5 sm:p-3 select-none opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                  style={{ backgroundColor: mockupPanel(color.hex) }}
                />
              )}
            </>
          ) : (
            <span
              className="absolute inset-0 flex items-center justify-center text-xs"
              style={{ color: dark ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.6)' }}
            >
              {color.name}
            </span>
          )}
        </span>
        <span className="block mt-3 text-base sm:text-lg text-[#0d0d0d] leading-snug group-hover:underline" style={{ ...LORA, fontWeight: 600 }}>
          {product.name}
        </span>
        <span className="block text-base text-[#8a6a1a]" style={{ ...LORA, fontWeight: 700 }}>
          ${product.price}
        </span>
        {/* Which colors it comes in. Small on purpose: these are not
            buttons, the pickers are in the dialog at full size. */}
        <span className="flex items-center gap-1.5 mt-2 mb-3 min-h-4">
          {product.colors.length > 1 ? (
            <>
              {product.colors.map(c => (
                <span key={c.name} aria-hidden className="w-4 h-4 rounded-full border border-[#cfc6b6]" style={{ backgroundColor: c.hex }} />
              ))}
              <span className="sr-only">{product.colors.length} colors</span>
            </>
          ) : (
            <span className="text-xs text-[#777]">{product.sizes.length > 1 ? color.name : 'One size'}</span>
          )}
        </span>
      </button>
      {direct ? (
        <button
          type="button"
          onClick={addNow}
          className={`mt-auto w-full min-h-12 px-2 text-xs sm:text-sm font-bold uppercase tracking-wider transition-colors cursor-pointer ${
            justAdded ? 'bg-[#2a7a2a] text-white' : 'bg-[#D4A843] text-[#0d0d0d] hover:bg-[#c49a3a]'
          }`}
        >
          <span aria-hidden>{justAdded ? 'Added' : 'Add to order'}</span>
          <span className="sr-only">{justAdded ? `Added: ${product.name}` : `Add to order: ${product.name}`}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onOpen(product.id)}
          aria-haspopup="dialog"
          aria-label={`${pick}: ${product.name}`}
          className="mt-auto w-full min-h-12 px-2 text-xs sm:text-sm font-bold uppercase tracking-wider border border-[#0d0d0d] bg-white text-[#0d0d0d] hover:bg-[#0d0d0d] hover:text-white transition-colors cursor-pointer"
        >
          {pick}
        </button>
      )}
    </li>
  );
}

/**
 * The open piece, over the page. A bottom sheet on a phone, a centered
 * panel on a wide screen. The native dialog keeps focus inside it and
 * closes on Escape; a tap on the dimmed page behind closes it too.
 */
function PieceDialog({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // A press that began on the dimmed page. A drag that starts inside
  // the piece and ends outside it (selecting text) is not a close.
  const pressedOutside = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (product && !el.open) {
      el.showModal();
      // Start on the close button, not on the scrolling panel.
      closeRef.current?.focus({ preventScroll: true });
    }
    if (!product && el.open) el.close();
    // The page behind stays put while the piece is open.
    document.documentElement.style.overflow = product ? 'hidden' : '';
    return () => {
      document.documentElement.style.overflow = '';
    };
  }, [product]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="piece-title"
      // Escape: the browser closes the dialog, then the page forgets the piece.
      onClose={() => {
        if (product) onClose();
      }}
      onPointerDown={e => {
        pressedOutside.current = e.target === ref.current;
      }}
      onClick={e => {
        if (e.target === ref.current && pressedOutside.current) onClose();
        pressedOutside.current = false;
      }}
      className="fixed inset-0 m-0 p-0 w-full h-full max-w-none max-h-none bg-transparent backdrop:bg-black/55 open:flex items-end md:items-center justify-center"
    >
      {product && (
        <div className="w-full md:max-w-5xl max-h-[92dvh] md:max-h-[90dvh] overflow-y-auto overscroll-contain bg-[#FFF8F0] border-t md:border border-[#e8e0d4] shadow-2xl">
          <div className="sticky top-0 z-10 flex items-start justify-between gap-3 bg-[#FFF8F0] border-b border-[#e8e0d4] pl-5 md:pl-8 pr-2 py-2">
            <div className="py-1">
              <h2 id="piece-title" className="text-xl md:text-2xl text-[#0d0d0d] leading-tight" style={{ ...LORA, fontWeight: 600 }}>
                {product.name}
              </h2>
              <p className="text-lg text-[#8a6a1a] leading-tight" style={{ ...LORA, fontWeight: 700 }}>
                ${product.price}
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="shrink-0 w-12 h-12 inline-flex items-center justify-center text-[#0d0d0d] hover:bg-[#f0e8da] cursor-pointer"
            >
              <svg viewBox="0 0 20 20" className="w-5 h-5" fill="none" aria-hidden>
                <path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div className="px-5 md:px-8 pt-4 pb-8">
            <PieceDetail key={product.id} product={product} onAdded={onClose} />
          </div>
        </div>
      )}
    </dialog>
  );
}

// Gifts sit ahead of kids: they are the low-price add-ons, and they
// used to be the last thing on a very long page.
// `face` is the piece whose photo stands for the shelf on its jump
// button, the same one the home page tile uses (src/lib/home-tiles.ts).
// Kids shows the youth crewneck: its model is a young girl, where the
// youth hoodie's reads as a teenager (Kevin, 2026-12-08).
const SHELVES: { key: 'drop' | 'gifts' | 'kids'; eyebrow: string; heading: string; jump: string; face: string }[] = [
  { key: 'drop', eyebrow: 'The fall drop', heading: 'Same number. Warmer.', jump: 'Warmer', face: 'hoodie' },
  { key: 'gifts', eyebrow: 'Gifts', heading: 'Small gifts, each with its own number.', jump: 'Gifts', face: 'ornament' },
  { key: 'kids', eyebrow: 'For kids', heading: 'Same number. Smaller sizes.', jump: 'Kids', face: 'youth-crewneck' },
];

/** Columns past two-across, picked so a shelf of four or five leaves no piece alone on a row where it fits. */
function cols(count: number): string {
  if (count === 4) return 'md:grid-cols-4';
  if (count === 5) return 'md:grid-cols-3 lg:grid-cols-5';
  return 'md:grid-cols-3 lg:grid-cols-4';
}

/** The shelves with something to sell, in page order. The shop's jump row reads this too. */
export function openShelves() {
  // The colorway tees have their own card above, even once they print
  // at Printful, and the Gold Edition tee sits under that card (teeExtras).
  const printful = PRODUCTS.filter(p => p.fulfillment === 'printful' && p.available && (p.garment !== 'tee' || !!p.sleevePrint));
  return SHELVES.map(s => ({ ...s, products: printful.filter(p => (p.shelf ?? 'drop') === s.key) })).filter(s => s.products.length > 0);
}

/**
 * Tees that are their own piece, shown with the tees and not on a
 * shelf. Until 2026-12-08 the Gold Edition tee was the first piece on
 * the warm shelf, so a tee was the photo on the "Warmer" button.
 */
export function teeExtras(): Product[] {
  return PRODUCTS.filter(p => p.fulfillment === 'printful' && p.available && p.shelf === 'tees');
}

/** A small photo for a shelf's jump button: its face piece when that is for sale, else its first. */
export function shelfPhoto(products: Product[], face?: string): string | null {
  const p = products.find(x => x.id === face) ?? products[0];
  return p ? mockupPhoto(p.id, p.colors[0].name, 'front') : null;
}

export function SeasonalDrop() {
  const shelves = openShelves();
  const extras = teeExtras();
  const [openId, setOpenId] = useState<string | null>(null);
  // True when this visit put the piece in the address bar, so Back is ours to use.
  const pushed = useRef(false);

  useEffect(() => {
    const ids = new Set([...teeExtras(), ...openShelves().flatMap(s => s.products)].map(p => p.id));
    const sync = () => {
      // Read as written: piece ids are plain letters, and decoding a
      // stray "%" in someone's link would throw and take the page down.
      const id = window.location.hash.slice(1);
      setOpenId(ids.has(id) ? id : null);
      // Ours to go Back from only when this entry is one open() made
      // (Back then Forward lands on it again).
      pushed.current = ids.has(id) && window.history.state?.piece === id;
    };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address bar only exists in the browser
    sync();
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const open = useCallback((id: string) => {
    window.history.pushState({ piece: id }, '', `#${id}`);
    pushed.current = true;
    setOpenId(id);
  }, []);

  const close = useCallback(() => {
    if (pushed.current) {
      // Back takes the piece out of the address bar, and popstate closes it.
      pushed.current = false;
      window.history.back();
    } else {
      // Opened by a link: there is no entry of ours to go back to.
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setOpenId(null);
  }, []);

  if (shelves.length === 0 && extras.length === 0) return null;
  const openProduct = openId ? [...extras, ...shelves.flatMap(s => s.products)].find(p => p.id === openId) ?? null : null;

  return (
    <>
      {/* Part of the tee section: pulled up under the tee card, with no
          rule above it. */}
      {extras.length > 0 && (
        <section className="px-5 pb-14 md:pb-20 -mt-6 md:-mt-10">
          <ul role="list" className="max-w-2xl mx-auto grid gap-3">
            {extras.map(p => (
              <TeeExtra key={p.id} product={p} onOpen={open} />
            ))}
          </ul>
        </section>
      )}
      {shelves.map(shelf => (
        <section key={shelf.key} id={`shelf-${shelf.key}`} className="scroll-mt-20 px-5 pt-12 pb-14 md:pt-16 md:pb-20 border-t border-[#e8e0d4]">
          <div className="max-w-6xl mx-auto">
            <p className="text-xs font-bold text-[#8a6a1a] uppercase tracking-[0.3em] mb-2 text-center">{shelf.eyebrow}</p>
            <h2 className="text-2xl md:text-4xl text-[#0d0d0d] mb-2 text-center" style={{ ...LORA, fontWeight: 600 }}>
              {shelf.heading}
            </h2>
            {/* Said once per shelf, so a piece added from its tile is no shipping surprise in the cart. */}
            <div className="text-center mb-4 md:mb-6">
              <ShippingNote />
            </div>
            <ul role="list" className={`grid grid-cols-2 ${cols(shelf.products.length)} gap-x-4 gap-y-10 md:gap-x-6`}>
              {shelf.products.map(p => (
                <PieceTile key={p.id} product={p} onOpen={open} />
              ))}
            </ul>
          </div>
        </section>
      ))}
      <PieceDialog product={openProduct} onClose={close} />
    </>
  );
}
