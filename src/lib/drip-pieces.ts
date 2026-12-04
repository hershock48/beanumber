/**
 * The shirt drip emails (src/app/api/cron/drip/route.ts) were written
 * for tees: "your shirt", "check the back of the shirt", "wear it with
 * pride". A buyer whose Printful piece is a hoodie, a tote, a mug or a
 * sticker gets the same emails with the words swapped for their piece.
 *
 * Links are left alone: "/shirts" in an href or a printed URL is a
 * page, not a word about their piece. Lives apart from the route so
 * tests can read it without the database.
 */

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/**
 * `piece` is pieceName() of their piece, `where` is numberPlace(),
 * `worn` is isWorn(). A tee ("shirt", "on the back") comes back as is.
 */
export function swapPieceWords(text: string, piece: string, where: string, worn: boolean): string {
  if (piece === 'shirt' && where === 'on the back' && worn) return text;
  const plural = `${piece}s`;
  let out = text;

  // The mug and the sticker carry the number somewhere other than the back.
  if (where !== 'on the back') {
    out = out
      .replace(
        /check the back of the shirt\. There&rsquo;s a number \w+ below the main design, and that number/g,
        `find the number ${where}. That number`
      )
      .replace(
        /check the back of each one\. Every shirt has a different number \w+ below the main design, and every number/g,
        'look at each one. Every one has its own number, and every number'
      )
      .replace(/Each one has a different number \w+ on the back/g, 'Each one has its own number')
      .replace(/the number on the back/g, `the number ${where}`)
      .replace(/flip your shirts over, read the numbers off the back/g, `pick up your ${plural}, read the numbers off them`)
      .replace(/flip your shirt over, read the number off the back/g, `pick up your ${piece}, read the number off it`);
  }

  if (!worn) out = out.replace(/Wear (the|your) shirts? with pride\./g, (_, the) => `Enjoy ${the} ${piece}.`);

  // The words themselves. Not after a slash or inside a word, so
  // "/shirts" and "beanumber.org/shirts" stay links.
  return out
    .replace(/(?<![/\w-])shirts\b/g, plural)
    .replace(/(?<![/\w-])Shirts\b/g, cap(plural))
    .replace(/(?<![/\w-])shirt\b/g, piece)
    .replace(/(?<![/\w-])Shirt\b/g, cap(piece));
}

/**
 * Which piece the drip talks about when a buyer has several: a tee if
 * there is one, else the first piece they wear, else the first piece.
 */
export function dripPiece<T extends { piece: string; worn: boolean }>(pieces: T[]): T | null {
  return pieces.find(p => p.piece === 'shirt') ?? pieces.find(p => p.worn) ?? pieces[0] ?? null;
}
