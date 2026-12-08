'use client';

/**
 * The Printful line on /shirts: the pieces Printful prints and ships.
 * Reads the catalog (src/lib/products.ts) and renders one card per
 * available Printful product with a color picker, a size row (none for
 * one-size pieces), and the same two-button add pattern the tees use
 * (Shirt + Stay first). Cards sit on three shelves: the drop, kids, and
 * gifts (Product.shelf).
 *
 * A shelf with no available product renders nothing, so each can ship
 * dark and light up when Kevin flips a product on.
 */

import { useState } from 'react';
import { useCart } from '@/components/CartContext';
import { PRODUCTS, numberPlaceOf, type Product } from '@/lib/products';
import { mockupDetail, mockupLabels, mockupPanel, mockupPhoto } from '@/lib/mockups';
import Image from 'next/image';

function SeasonalCard({ product }: { product: Product }) {
  const [color, setColor] = useState(product.colors[0]);
  // One-size pieces (the tote, mug, ornament, sticker) need no pick.
  const oneSize = product.sizes.length === 1;
  const [size, setSize] = useState<string | null>(oneSize ? product.sizes[0] : null);
  const [error, setError] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState(false);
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
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1500);
  }

  // White and gold ink both go on dark garments.
  const dark = color.ink !== 'black';
  const front = mockupPhoto(product.id, color.name, 'front');
  const back = mockupPhoto(product.id, color.name, 'back');
  // The Gold Edition's sleeve line, up close.
  const detail = mockupDetail(product.id);

  return (
    <div className="flex flex-col md:flex-row gap-6 md:gap-14 items-center" id={product.id}>
      {/* Printful mockups of the picked color, front and back. A color
          without photos falls back to a swatch with the number stamp. */}
      <div className="flex-1 w-full">
        {front && back ? (
          <div className="grid grid-cols-2 gap-2 sm:gap-4">
            {([[mockupLabels(product.id)[0], front], [mockupLabels(product.id)[1], back]] as const).map(([label, src]) => (
              <div
                key={label}
                className="p-2 sm:p-4 flex flex-col items-center border border-[#e8e0d4]"
                style={{ backgroundColor: mockupPanel(color.hex) }}
              >
                <Image
                  src={src}
                  alt={`${product.name} in ${color.name}, ${label.toLowerCase()}`}
                  width={900}
                  height={900}
                  sizes="(min-width: 768px) 25vw, 50vw"
                  className="w-full h-auto select-none"
                />
                <p className="text-xs text-[#999] mt-3 font-bold uppercase tracking-wider">{label}</p>
              </div>
            ))}
            {detail && (
              <div
                className="col-span-2 p-2 sm:p-4 flex flex-col items-center border border-[#e8e0d4]"
                style={{ backgroundColor: mockupPanel(color.hex) }}
              >
                <Image
                  src={detail.src}
                  alt={`${product.name} in ${color.name}, ${detail.label.toLowerCase()}`}
                  width={900}
                  height={900}
                  sizes="(min-width: 768px) 50vw, 100vw"
                  className="w-full h-auto select-none"
                />
                <p className="text-xs text-[#999] mt-3 font-bold uppercase tracking-wider">{detail.label}</p>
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
        <p className="text-xs text-[#999] mt-3 text-center">
          {product.garment === 'sticker'
            ? `Sample shown. Every sticker is printed with a number ${numberPlaceOf(product)}.`
            : `Sample shown. Every piece is printed with its own number ${numberPlaceOf(product)}.`}
        </p>
      </div>

      <div className="flex-1 w-full">
        <h2 className="text-3xl md:text-4xl text-[#0d0d0d] mb-1" style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}>
          {product.name}
        </h2>
        <p className="text-2xl text-[#D4A843] mb-4" style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 700 }}>
          ${product.price}
        </p>
        <p className="text-sm sm:text-base text-[#666] leading-relaxed mb-2">{product.description}</p>
        <p className="text-xs text-[#aaa]">{product.detail ?? 'Adult S to 2XL · Unisex · Printed to order, ships in about two weeks'}</p>

        <div className="mt-6">
          <p className="text-xs text-[#999] uppercase tracking-wider font-bold mb-2">Color</p>
          <div className="flex gap-2 flex-wrap mb-5">
            {product.colors.map(c => (
              <button
                key={c.name}
                type="button"
                onClick={() => setColor(c)}
                aria-label={c.name}
                title={c.name}
                className={`w-9 h-9 border-2 transition-all cursor-pointer ${
                  color.name === c.name ? 'border-[#0d0d0d] scale-110' : 'border-[#e8e0d4] hover:border-[#999]'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
            <span className="self-center text-xs text-[#666] ml-1">{color.name}</span>
          </div>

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
                className={`min-w-12 px-3 h-10 text-sm font-semibold border transition-all cursor-pointer ${
                  size === s ? 'bg-[#0d0d0d] text-white border-[#0d0d0d]' : 'bg-white text-[#555] border-[#e8e0d4] hover:border-[#999]'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          </>
          )}

          {error && <p className="text-sm text-red-600 mb-3">{error}</p>}

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => add(true)}
              className="flex-1 bg-[#D4A843] text-[#0d0d0d] px-6 py-4 font-bold text-sm uppercase tracking-wider text-balance hover:bg-[#c49a3a] transition-colors cursor-pointer"
            >
              {justAdded ? 'Added' : `${product.name} + Stay · $${product.price} + $25/mo`}
            </button>
            <button
              type="button"
              onClick={() => add(false)}
              className="sm:w-40 border border-[#0d0d0d] text-[#0d0d0d] px-4 py-3 font-semibold text-sm text-balance hover:bg-[#0d0d0d] hover:text-white transition-colors cursor-pointer"
            >
              {justAdded ? 'Added' : `Just the ${product.name.toLowerCase()}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const SHELVES: { key: NonNullable<Product['shelf']>; eyebrow: string; heading: string }[] = [
  { key: 'drop', eyebrow: 'The fall drop', heading: 'Same number. Warmer.' },
  { key: 'kids', eyebrow: 'For kids', heading: 'Same number. Smaller sizes.' },
  { key: 'gifts', eyebrow: 'Gifts', heading: 'Small gifts, each with its own number.' },
];

export function SeasonalDrop() {
  // The colorway tees have their own cards above, even once they print
  // at Printful. The Gold Edition is a tee but shows here with the drop.
  const printful = PRODUCTS.filter(p => p.fulfillment === 'printful' && p.available && (p.garment !== 'tee' || !!p.sleevePrint));
  const shelves = SHELVES.map(s => ({ ...s, products: printful.filter(p => (p.shelf ?? 'drop') === s.key) })).filter(s => s.products.length > 0);
  if (shelves.length === 0) return null;
  return (
    <>
      {shelves.map(shelf => (
        <section key={shelf.key} id={`shelf-${shelf.key}`} className="px-5 pb-24 border-t border-[#e8e0d4] pt-16">
          <div className="max-w-6xl mx-auto">
            <p className="text-xs font-bold text-[#D4A843] uppercase tracking-[0.3em] mb-3 text-center">{shelf.eyebrow}</p>
            <h2 className="text-3xl md:text-4xl text-[#0d0d0d] mb-12 text-center" style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}>
              {shelf.heading}
            </h2>
            <div className="space-y-16 md:space-y-28">
              {shelf.products.map(p => (
                <SeasonalCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        </section>
      ))}
    </>
  );
}
