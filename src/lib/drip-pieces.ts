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

  if (!worn) {
    out = out
      .replace(/Wear (the|your) (shirts?) with pride\./g, (_, the, w) => `Enjoy ${the} ${w === 'shirts' ? plural : piece}.`)
      .replace(/who&rsquo;s wearing their number/g, 'who has their number')
      .replace(/Open the bag/g, 'Open it up');
  }

  // Said of every buyer, not of this one's piece.
  out = out.replace(/Shirt buyers and sponsors/g, 'Buyers and sponsors');
  // "a shirt" to "an ornament".
  if (/^[aeiou]/.test(piece)) out = out.replace(/\b([Aa]) shirt\b/g, '$1n shirt');

  // The words themselves. Not after a slash or inside a word, so
  // "/shirts" and "beanumber.org/shirts" stay links.
  return out
    .replace(/(?<![/\w-])shirts\b/g, plural)
    .replace(/(?<![/\w-])Shirts\b/g, cap(plural))
    .replace(/(?<![/\w-])shirt\b/g, piece)
    .replace(/(?<![/\w-])Shirt\b/g, cap(piece));
}

export interface DripPiece {
  piece: string;
  where: string;
  worn: boolean;
}

/**
 * Which piece the drip talks about. One kind of piece: that one. A cart
 * of different kinds (a hoodie and a mug) is "pieces", with the number
 * "on the back" only when every one has it there, and "with pride" only
 * when every one is worn.
 */
export function dripPiece(pieces: DripPiece[]): DripPiece | null {
  if (pieces.length === 0) return null;
  const first = pieces[0];
  if (pieces.every(p => p.piece === first.piece)) return first;
  return {
    piece: 'piece',
    where: pieces.every(p => p.where === first.where) ? first.where : 'on it',
    worn: pieces.every(p => p.worn),
  };
}
