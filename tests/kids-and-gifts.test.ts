import assert from 'node:assert/strict';
import {
  BACK_AREAS,
  FRONT_AREAS,
  backAreaFor,
  backPlacementSvg,
  frontAreaFor,
  frontPlacementSvg,
  parsePieceFile,
  pieceSvg,
  placementFiles,
} from '../src/lib/printful/print-files';
import { PRODUCTS, getProduct, numberPlaceOf } from '../src/lib/products';
import { isWorn, numberPlace, pieceName, shippedEmail } from '../src/lib/printful/shipped-email';
import { packingSlipMessage } from '../src/lib/printful/orders-copy';
import { shirtConfirmationEmail } from '../src/lib/shirt-confirmation-email';
import { dripPiece, swapPieceWords } from '../src/lib/drip-pieces';

const NEW = ['youth-hoodie', 'youth-crewneck', 'toddler-tee', 'baby-one-piece', 'ornament', 'tote', 'mug', 'sticker'];

// Every new piece exists, prints at Printful, stays hidden, and has a
// Printful variant for every color and size it offers.
for (const id of NEW) {
  const p = getProduct(id);
  assert.ok(p, id);
  assert.equal(p.fulfillment, 'printful', id);
  assert.equal(p.available, false, `${id} is hidden until Kevin sets the price`);
  assert.ok(p.shelf === 'kids' || p.shelf === 'gifts', id);
  assert.ok(p.detail, `${id} has its own detail line`);
  for (const c of p.colors) for (const z of p.sizes) assert.equal(typeof c.printfulVariants?.[z], 'number', `${id} ${c.name} ${z}`);
}
// Youth sizes read "Youth XS" in the shop, so the shipped email adds the youth letter.
assert.deepEqual(getProduct('youth-hoodie')!.sizes, ['Youth XS', 'Youth S', 'Youth M', 'Youth L', 'Youth XL']);
assert.deepEqual(getProduct('mug')!.sizes, ['11 oz']);
assert.deepEqual(getProduct('ornament')!.sizes, ['One size']);
assert.equal(getProduct('ornament')!.colors[0].printfulVariants!['One size'], 23136); // Round
assert.equal(getProduct('sticker')!.colors[0].printfulVariants!['3 in'], 10163);

// Print areas, from Printful's designer.
assert.equal(frontAreaFor('youth-hoodie', 'Youth XS').key, 'youth-hoodie');
assert.equal(backAreaFor('youth-hoodie', 'Youth XL').h, 13.8);
assert.equal(frontAreaFor('youth-crewneck', 'Youth L'), FRONT_AREAS['youth-sm']);
assert.equal(backAreaFor('youth-crewneck', 'Youth L'), BACK_AREAS['youth-sm']);
assert.equal(backAreaFor('toddler-tee', '2T'), BACK_AREAS.toddler);
assert.equal(backAreaFor('baby-bodysuit', '3-6m'), BACK_AREAS.baby);
assert.equal(frontAreaFor('tote', 'One size'), FRONT_AREAS.tote);
assert.throws(() => frontAreaFor('mug', '11 oz'));
assert.throws(() => backAreaFor('sticker', '3 in'));
assert.match(backPlacementSvg(412, 'black', BACK_AREAS.toddler), /width="2100" height="2400"/);
assert.match(frontPlacementSvg('white', FRONT_AREAS['youth-hoodie'], 'ornament'), /width="3450" height="2760"/);

// Every product gets files Printful can take; the number rides in the URL.
for (const p of PRODUCTS) {
  const c = p.colors[0];
  const files = placementFiles(p, c.ink, p.sizes[0], 412);
  assert.ok(files.length >= 1, p.id);
  if (p.garment === 'mug' || p.garment === 'sticker') {
    assert.deepEqual(files.map(f => f.type), ['default'], p.id);
    assert.match(files[0].url, new RegExp(`/print/piece/${p.garment}-412\\.png\\?ink=`), p.id);
  } else {
    assert.deepEqual(files.map(f => f.type).slice(0, 2), ['front', 'back'], p.id);
    assert.ok(files.some(f => /412/.test(f.url)), `${p.id} carries the number`);
  }
}
const orn = placementFiles(getProduct('ornament')!, 'gold', 'One size', 412);
assert.match(orn[0].url, /\/print\/piece\/ornament-front\.png\?ink=gold/);
assert.match(orn[1].url, /\/print\/piece\/ornament-back-412\.png\?ink=gold/);

// Piece files: sizes at 300 DPI, the number required where it prints.
assert.match(pieceSvg('mug', 412, 'black'), /width="2700" height="1050"/);
assert.match(pieceSvg('sticker', 412, 'white'), /width="900" height="900"/);
assert.match(pieceSvg('ornament-back', 412, 'gold'), /fill="#D4A843"/);
assert.doesNotThrow(() => pieceSvg('ornament-front', null, 'gold'));
assert.throws(() => pieceSvg('mug', null, 'black'));
assert.deepEqual(parsePieceFile('mug-412.png'), { file: 'mug', shirtNumber: 412 });
assert.deepEqual(parsePieceFile('ornament-back-7.png'), { file: 'ornament-back', shirtNumber: 7 });
assert.deepEqual(parsePieceFile('ornament-front.png'), { file: 'ornament-front', shirtNumber: null });
assert.equal(parsePieceFile('mug-0.png'), null);
assert.equal(parsePieceFile('ornament-front-4.png'), null);
assert.equal(parsePieceFile('../mug-4.png'), null);

// What the copy calls each piece, and where its number is.
assert.equal(pieceName('youth-hoodie'), 'hoodie');
assert.equal(pieceName('youth-crewneck'), 'crewneck');
assert.equal(pieceName('toddler-tee'), 'shirt');
assert.equal(pieceName('baby-one-piece'), 'one-piece');
assert.equal(pieceName('mug'), 'mug');
assert.equal(numberPlace('mug'), 'on the side');
assert.equal(numberPlace('sticker'), 'on it');
assert.equal(numberPlace('ornament'), 'on the back');
assert.equal(numberPlaceOf(getProduct('tote')), 'on the back');
assert.equal(isWorn('tote'), false);
assert.equal(isWorn('youth-hoodie'), true);

// The slip and the shipped email say the piece and where its number is.
const mugSlip = packingSlipMessage('mug', { where: 'on the side' });
assert.match(mugSlip, /The number on the side is theirs\./);
assert.match(mugSlip, /The mug is how you meet them\./);
assert.doesNotMatch(mugSlip, /shirt|on the back/);
const mugShipped = shippedEmail({ name: 'Ronna Smith', productId: 'mug' });
assert.match(mugShipped.subject, /Your mug shipped/);
assert.match(mugShipped.html, /Find the number on the side\./);
assert.doesNotMatch(mugShipped.html, /on the back|The shirt is/);
assert.match(shippedEmail({ name: 'R', productId: 'youth-hoodie', size: 'Youth M' }).html, /For the kid wearing it/);

// The confirmation says where to look on a mug or a sticker.
const conf = shirtConfirmationEmail(
  { name: 'Ronna Smith', email: 'r@x.co', shirtName: 'Sticker', shirtColor: 'Black', shirtSize: '3 in', amount: 8, printful: true, piece: 'sticker', where: 'on it' } as never,
  'https://www.beanumber.org'
);
assert.match(conf.subject, /Your sticker is being made/);
assert.match(conf.html, /find the number on it\./);
assert.doesNotMatch(conf.html, /look at the back/);

// Drip emails written for tees read right for other pieces.
const tee = 'When it arrives, check the back of the shirt. There&rsquo;s a number printed below the main design, and that number belongs';
assert.equal(swapPieceWords(tee, 'shirt', 'on the back', true), tee);
assert.equal(
  swapPieceWords(tee, 'mug', 'on the side', false),
  'When it arrives, find the number on the side. That number belongs'
);
assert.equal(swapPieceWords('Your shirt is on its way', 'hoodie', 'on the back', true), 'Your hoodie is on its way');
assert.equal(swapPieceWords('Wear the shirt with pride.', 'ornament', 'on the back', false), 'Enjoy the ornament.');
assert.equal(swapPieceWords('Wear the shirt with pride.', 'hoodie', 'on the back', true), 'Wear the hoodie with pride.');
assert.equal(
  swapPieceWords('flip your shirt over, read the number off the back, and go', 'sticker', 'on it', false),
  'pick up your sticker, read the number off it, and go'
);
// Links stay links.
const link = '<a href="https://www.beanumber.org/shirts">beanumber.org/shirts</a> Every Shirt has a Number';
assert.equal(swapPieceWords(link, 'tote', 'on the back', false), '<a href="https://www.beanumber.org/shirts">beanumber.org/shirts</a> Every Tote has a Number');
assert.deepEqual(dripPiece([{ piece: 'mug', worn: false }, { piece: 'hoodie', worn: true }]), { piece: 'hoodie', worn: true });
assert.deepEqual(dripPiece([{ piece: 'mug', worn: false }, { piece: 'shirt', worn: true }]), { piece: 'shirt', worn: true });
assert.equal(dripPiece([]), null);

console.log('kids-and-gifts: ok');
