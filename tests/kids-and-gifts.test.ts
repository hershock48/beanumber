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
    assert.deepEqual(files.map(f => f.type).slice(0, 2), ['default', 'back'], p.id);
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
const youthHoodie = shippedEmail({ name: 'R', productId: 'youth-hoodie', size: 'Youth M' }).html;
assert.match(youthHoodie, /For the kid wearing it/);
// The youth note says their piece.
assert.match(youthHoodie, /you have your hoodie!/);
assert.match(youthHoodie, /with this hoodie you/);
assert.doesNotMatch(youthHoodie, /your shirt|this shirt/);

// The confirmation says where to look on a mug or a sticker.
const conf = shirtConfirmationEmail(
  { name: 'Ronna Smith', email: 'r@x.co', shirtName: 'Sticker', shirtColor: 'Black', shirtSize: '3 in', amount: 8, printful: true, piece: 'sticker', where: 'on it' } as never,
  'https://www.beanumber.org'
);
assert.match(conf.subject, /Your sticker is being made/);
assert.match(conf.html, /find the number on it\./);
assert.doesNotMatch(conf.html, /look at the back/);
// Kevin's founder letter names the piece on its way.
assert.match(conf.html, /The sticker on its way to you/);
assert.doesNotMatch(conf.html, /The shirt on its way/);

// A cart that mixes a hoodie and a mug never says every number is on the back.
const mixedConf = shirtConfirmationEmail(
  {
    name: 'Ronna Smith', email: 'r@x.co', shirtName: 'Hoodie', shirtColor: 'Navy', shirtSize: 'L', amount: 70, printful: true,
    piece: 'hoodie', where: 'on it', alreadySponsoring: true, lines: ['Hoodie · Navy · L', 'Mug · 11 oz'],
  } as never,
  'https://www.beanumber.org'
);
assert.match(mixedConf.html, /find the number on each one\./);
assert.match(mixedConf.html, /enter the numbers at/);
assert.match(mixedConf.html, /Everything on its way to you/);
assert.doesNotMatch(mixedConf.html, /on the back/);
// Tees alone read as before.
const teesConf = shirtConfirmationEmail(
  { name: 'R', email: 'r@x.co', shirtName: 'Onyx', shirtColor: 'Onyx', shirtSize: 'L', amount: 50, printful: true, piece: 'shirt', where: 'on the back', lines: ['Onyx · L', 'Meadow · M'] } as never,
  'https://www.beanumber.org'
);
assert.match(teesConf.html, /look at the back of each one/);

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
// Grammar and the words that only fit something worn.
assert.equal(swapPieceWords('You bought a shirt and signed up', 'ornament', 'on the back', false), 'You bought an ornament and signed up');
assert.equal(swapPieceWords('You bought a shirt and signed up', 'mug', 'on the side', false), 'You bought a mug and signed up');
assert.equal(swapPieceWords('Wear the shirts with pride.', 'mug', 'on the side', false), 'Enjoy the mugs.');
assert.equal(
  swapPieceWords('Open the bag, find the number. The kids see who&rsquo;s wearing their number.', 'mug', 'on the side', false),
  'Open it up, find the number. The kids see who has their number.'
);
assert.equal(swapPieceWords('Shirt buyers and sponsors here keep it stocked.', 'hoodie', 'on the back', true), 'Buyers and sponsors here keep it stocked.');
assert.equal(swapPieceWords('Shirt buyers and sponsors here keep it stocked.', 'shirt', 'on the back', true), 'Shirt buyers and sponsors here keep it stocked.');

// One kind of piece is that piece; a mixed cart is "pieces", and only
// says "on the back" or "with pride" when every piece fits it.
const hoodie = { piece: 'hoodie', where: 'on the back', worn: true };
const mug = { piece: 'mug', where: 'on the side', worn: false };
const shirt = { piece: 'shirt', where: 'on the back', worn: true };
assert.deepEqual(dripPiece([hoodie, hoodie]), hoodie);
assert.deepEqual(dripPiece([mug, hoodie]), { piece: 'piece', where: 'on it', worn: false });
assert.deepEqual(dripPiece([shirt, hoodie]), { piece: 'piece', where: 'on the back', worn: true });
assert.equal(dripPiece([]), null);
const mixed = dripPiece([mug, hoodie])!;
assert.equal(
  swapPieceWords(
    'When they arrive, check the back of each one. Every shirt has a different number printed below the main design, and every number belongs',
    mixed.piece,
    mixed.where,
    mixed.worn
  ),
  'When they arrive, look at each one. Every one has its own number, and every number belongs'
);

console.log('kids-and-gifts: ok');
