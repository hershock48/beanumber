import assert from 'node:assert/strict';
import { pieceName, shippedEmail } from '../src/lib/printful/shipped-email';
import {
  GIFT_NOTE_MAX,
  MONTHLY_NOTE,
  PACKING_SLIP_MAX,
  PACKING_SLIP_MESSAGE,
  REORDER_NOTE,
  cleanGiftNote,
  giftNoteFromNotes,
  giftNoteNotesLine,
  notesSayMonthly,
  notesSayReorder,
  packingSlipMessage,
  sameNumberAsFromNotes,
  sameNumberNote,
} from '../src/lib/printful/orders-copy';
import { shirtConfirmationEmail } from '../src/lib/shirt-confirmation-email';

const noStyles = (html: string) => html.replace(/style="[^"]*"/g, '');
const EM_DASH = /—|&mdash;/;

assert.equal(pieceName('onyx'), 'shirt');
assert.equal(pieceName('long-sleeve'), 'long sleeve');
assert.equal(pieceName('hoodie'), 'hoodie');
assert.equal(pieceName(null), 'shirt');
assert.equal(pieceName('crewneck'), 'crewneck');
assert.equal(pieceName('gold'), 'shirt');

// ── Shipped email: does the job of the card, the letter sheet, and the youth letter.
const e = shippedEmail({ name: 'Ronna Smith', productId: 'hoodie', size: 'XL', trackingUrl: 'https://t.example/1?a=1&b=2', carrier: 'USPS' });
assert.equal(e.subject, 'Your hoodie shipped.');
assert.match(e.html, /Hey Ronna,/);
assert.match(e.html, /on its way with USPS/);
assert.match(e.html, /href="https:\/\/t\.example\/1\?a=1&amp;b=2"/);
assert.match(e.html, /Find the number on the back/);
assert.match(e.html, /Your hoodie comes with one letter to them and one letter back/);
assert.match(e.html, /what they eat for breakfast/);
assert.match(e.html, /Take a photo of the whole page/);
assert.match(e.html, /The rest is on us/);
assert.match(e.html, /href="https:\/\/www\.beanumber\.org\/letter"/);
assert.match(e.html, /monthly photos/);
assert.match(e.html, /501\(c\)\(3\)/);
assert.match(e.html, /Every Number has a name/);
assert.match(e.html, /Forward this email/);
assert.doesNotMatch(e.html, /For the kid wearing it/);
// The number is never in the email: the reveal stays in the box.
assert.doesNotMatch(noStyles(e.html), /#\d|\b0\d{3}\b/);
assert.doesNotMatch(e.html, EM_DASH);

// Youth sizes add Kevin's note for the kid.
const y = shippedEmail({ name: 'Dana', productId: 'onyx', size: 'Youth M' });
assert.match(y.html, /For the kid wearing it/);
assert.match(y.html, /Mr\. Kevin/);
assert.doesNotMatch(y.html, EM_DASH);

const bare = shippedEmail({ name: null, productId: 'onyx' });
assert.equal(bare.subject, 'Your shirt shipped.');
assert.match(bare.html, /Hey there,/);
assert.doesNotMatch(bare.html, /Track the package/);

// ── Packing slip: the folded card's job, in plain text, for whoever opens the box.
assert.match(PACKING_SLIP_MESSAGE, /^This Number has a name\./);
assert.match(PACKING_SLIP_MESSAGE, /beanumber\.org/);
assert.match(PACKING_SLIP_MESSAGE, /number on the back is theirs/);
assert.match(packingSlipMessage('long sleeve'), /Your long sleeve comes with one letter/);
assert.match(PACKING_SLIP_MESSAGE, /\$25 a month is how you stay/);
assert.doesNotMatch(PACKING_SLIP_MESSAGE, /<|&[a-z]+;/); // plain text only
assert.doesNotMatch(PACKING_SLIP_MESSAGE, EM_DASH);
assert.ok(PACKING_SLIP_MESSAGE.length <= PACKING_SLIP_MAX, `slip message is ${PACKING_SLIP_MESSAGE.length} chars`);

// Printful refuses the whole order when the slip message is over 300
// characters (the first test order, 2026-12-16, bounced on exactly this).
// Every piece, every kind of slip, with and without the longest gift note.
{
  const pieces: Array<[string, string]> = [
    ['shirt', 'on the back'], ['long sleeve', 'on the back'], ['hoodie', 'on the back'],
    ['crewneck', 'on the back'], ['one-piece', 'on the back'], ['tote', 'on the back'],
    ['ornament', 'on the back'], ['mug', 'on the side'], ['sticker', 'on it'],
  ];
  const kinds = [{}, { sponsoring: true }, { reorder: true }, { sameNumberAs: 'long sleeve' }, { sameNumberAs: 'long sleeve', sponsoring: true }];
  const gifts = [{}, { giftNote: 'x'.repeat(400), giftFrom: 'Bartholomew Smith' }, { giftNote: 'Merry Christmas!', giftFrom: 'Maximiliana-Constantina Featherstonehaugh' }];
  for (const [piece, where] of pieces) {
    for (const kind of kinds) {
      for (const gift of gifts) {
        const slip = packingSlipMessage(piece, { where, ...kind, ...gift });
        assert.ok(slip.length <= PACKING_SLIP_MAX, `${piece} ${JSON.stringify(kind)} ${Object.keys(gift).length ? 'gift' : ''}: ${slip.length} chars`);
        assert.doesNotMatch(slip, EM_DASH);
        // Whoever opens the box can always find the kid, or (reorder) knows it is the same one.
        assert.match(slip, 'reorder' in kind ? /Same Number\. Same kid\./ : /beanumber\.org/);
      }
      // With no gift note nothing is dropped: the full slip fits.
      const full = packingSlipMessage(piece, { where, ...kind });
      if (!('reorder' in kind) && !('sponsoring' in kind)) assert.match(full, /\$25 a month is how you stay\./, `${piece} keeps the ask`);
      if ('sponsoring' in kind) assert.match(full, /they write back by hand/, `${piece} keeps the thanks`);
    }
  }
  // A long gift note is kept whole; our extra lines make the room.
  const noteKept = packingSlipMessage('long sleeve', { giftNote: 'y'.repeat(150), giftFrom: 'Bartholomew Smith' });
  assert.match(noteKept, /^y{150}\nFrom Bartholomew\n/);
}

// Sponsor slip: thanks them for the $25 a month instead of asking for it.
for (const piece of ['shirt', 'long sleeve', 'hoodie']) {
  const slip = packingSlipMessage(piece, { sponsoring: true });
  assert.match(slip, /^This Number has a name\./);
  assert.match(slip, /\$25 a month is already going to them/);
  assert.match(slip, /they write back by hand/);
  assert.doesNotMatch(slip, /how you stay|one letter back/);
  assert.doesNotMatch(slip, /<|&[a-z]+;/);
  assert.doesNotMatch(slip, EM_DASH);
  assert.ok(slip.length <= PACKING_SLIP_MAX);
  // Shirt-only names the garment.
  assert.match(packingSlipMessage(piece), new RegExp(`Your ${piece} comes with one letter`));
}
// The monthly marker on fulfillments.notes, as the cart webhook writes it.
assert.equal(notesSayMonthly(`Printful dropship ${MONTHLY_NOTE}`), true);
assert.equal(notesSayMonthly('Printful dropship'), false);
assert.equal(notesSayMonthly(null), false);

// ── Gift note: typed at checkout, kept on the notes, printed above our message.
assert.equal(cleanGiftNote('  Merry   Christmas!\n<b>Love</b> '), 'Merry Christmas! bLove/b');
assert.equal(cleanGiftNote('   '), null);
assert.equal(cleanGiftNote(null), null);
assert.equal(cleanGiftNote('x'.repeat(400))?.length, GIFT_NOTE_MAX);
// An emoji on the cutoff is dropped whole, never cut in half.
const HALF_EMOJI = /[\ud800-\udbff](?![\udc00-\udfff])/;
assert.equal(cleanGiftNote(`${'x'.repeat(GIFT_NOTE_MAX - 1)}🎄`), 'x'.repeat(GIFT_NOTE_MAX - 1));
assert.equal(cleanGiftNote('Merry Christmas 🎄'), 'Merry Christmas 🎄');
for (let pad = 0; pad < 4; pad++) {
  for (const giftFrom of ['Jo', 'N'.repeat(70), 'N'.repeat(71)]) {
    const slip = packingSlipMessage('shirt', { giftNote: 'x'.repeat(pad) + '🎄'.repeat(80), giftFrom });
    assert.doesNotMatch(slip, HALF_EMOJI);
    assert.ok(slip.length <= PACKING_SLIP_MAX);
  }
}
assert.equal(giftNoteNotesLine(''), '');
const giftNotes = `Printful dropship ${MONTHLY_NOTE}${giftNoteNotesLine('Merry Christmas, Sam!')}`;
assert.equal(giftNoteFromNotes(giftNotes), 'Merry Christmas, Sam!');
assert.equal(notesSayMonthly(giftNotes), true);
assert.equal(giftNoteFromNotes('Printful dropship'), null);
assert.equal(giftNoteFromNotes(null), null);
assert.equal(giftNoteFromNotes(`Printful dropship${giftNoteNotesLine('Gift note: hi')}`), 'Gift note: hi');
const giftSlip = packingSlipMessage('hoodie', { giftNote: 'Merry Christmas, Sam! Go meet them.', giftFrom: 'Ronna Smith' });
assert.match(giftSlip, /^Merry Christmas, Sam! Go meet them\.\nFrom Ronna\n/);
assert.ok(giftSlip.indexOf('Merry') < giftSlip.indexOf('This Number has a name.'));
// Already signed: no second signature.
assert.doesNotMatch(packingSlipMessage('shirt', { giftNote: 'Love you! Ronna', giftFrom: 'Ronna Smith' }), /From Ronna/);
assert.doesNotMatch(packingSlipMessage('shirt', { giftNote: 'Love, jo.', giftFrom: 'Jo Smith' }), /From Jo/);
// A name inside another word is not a signature.
assert.match(packingSlipMessage('shirt', { giftNote: 'Enjoy it!', giftFrom: 'Jo Smith' }), /^Enjoy it!\nFrom Jo\n/);
// A gift note that says "+monthly" does not make the buyer a sponsor.
assert.equal(notesSayMonthly(`Printful dropship${giftNoteNotesLine('+monthly forever')}`), false);
assert.equal(notesSayMonthly(`[Market] Printful dropship ${MONTHLY_NOTE}\nCustom number: 318`), true);
// No buyer name: the note alone.
assert.match(packingSlipMessage('shirt', { giftNote: 'Love you!' }), /^Love you!\n\n/);
// The longest note on the longest slip.
const longest = packingSlipMessage('long sleeve', { giftNote: 'x'.repeat(400), giftFrom: 'Bartholomew Smith' });
assert.ok(longest.length <= PACKING_SLIP_MAX, `gift slip is ${longest.length} chars`);
assert.doesNotMatch(longest, EM_DASH);
// No note: the slip is unchanged.
assert.equal(packingSlipMessage('shirt', { giftNote: '  ' }), PACKING_SLIP_MESSAGE);

// Shipped email for a sponsor: no ask, no one-letter limit.
const sp = shippedEmail({ name: 'Ronna', productId: 'long-sleeve', size: 'L', sponsoring: true });
assert.match(sp.html, /already sponsoring them/);
assert.doesNotMatch(sp.html, /how you stay|one letter back/);
assert.match(sp.html, /what they eat for breakfast/);
assert.doesNotMatch(sp.html, EM_DASH);
assert.doesNotMatch(noStyles(sp.html), /#\d|\b0\d{3}\b/);

// ── Order confirmation: Printful orders get the founder letter; in-house keep it in the bag.
const base = { email: 'a@b.co', name: 'Ronna Smith', shirtName: 'Christmas Hoodie', shirtColor: 'Sport Grey', shirtSize: 'XL', amount: 45 };
const pf = shirtConfirmationEmail({ ...base, printful: true }, 'https://www.beanumber.org');
assert.equal(pf.subject, 'Your shirt is being made right now.');
assert.match(pf.html, /being printed right now/);
assert.match(pf.html, /A note from me while you wait/);
assert.match(pf.html, /The shirt on its way to you/);
assert.match(pf.html, /number printed below/);
assert.doesNotMatch(pf.html, /\$25 today/); // the price is not always $25
assert.doesNotMatch(pf.html, EM_DASH);
const inhouse = shirtConfirmationEmail(base, 'https://www.beanumber.org');
assert.match(inhouse.html, /screen-printing it by hand/);
assert.match(inhouse.html, /number pressed below/);
assert.doesNotMatch(inhouse.html, /A note from me/);
const sponsoring = shirtConfirmationEmail({ ...base, printful: true, alreadySponsoring: true }, 'https://www.beanumber.org');
assert.match(sponsoring.subject, /sponsorship is active/);
// The piece is named: a hoodie is not a shirt.
const hood = shirtConfirmationEmail({ ...base, printful: true, alreadySponsoring: true, piece: 'hoodie', lines: ['Hoodie · Sport Grey · XL'] }, 'https://www.beanumber.org');
assert.equal(hood.subject, 'Your hoodie is being made (and your sponsorship is active).');
assert.match(hood.html, /after this hoodie/);
assert.match(hood.html, /When the hoodie arrives/);
assert.match(hood.html, /Hoodie · Sport Grey · XL/);
// A cart of several pieces lists each one and says each has its own number.
const cart = shirtConfirmationEmail(
  { ...base, shirtName: '2 shirts', shirtColor: 'assorted', shirtSize: 'assorted', printful: true, piece: 'hoodie', lines: ['Hoodie · Black · L', 'Onyx · M'] },
  'https://www.beanumber.org'
);
assert.equal(cart.subject, 'Your order is being made right now.');
assert.match(cart.html, /Hoodie · Black · L<br>Onyx · M/);
assert.match(cart.html, /Every piece has its own number printed/);
assert.match(cart.html, /a tracking email for each one/);
assert.doesNotMatch(cart.html, /assorted/);
const cartSp = shirtConfirmationEmail({ ...base, printful: true, alreadySponsoring: true, monthlyCount: 2, lines: ['Hoodie · Black · L', 'Onyx · M'] }, 'https://www.beanumber.org');
assert.match(cartSp.html, /\$50 \(\$25 for each of 2 kids\)/);
assert.match(cartSp.html, /When they arrive, enter the numbers on the back/);
assert.match(hood.html, /another \$25 will be charged/);
assert.doesNotMatch(cart.html, EM_DASH);
// No piece given: still a shirt, as before.
assert.equal(shirtConfirmationEmail({ ...base, printful: true }, 'https://www.beanumber.org').subject, 'Your shirt is being made right now.');


// ── A sticker that carries another piece's number (shared-numbers.ts).
// The notes marker names the piece, and reads back off the first line only.
assert.equal(sameNumberNote('hoodie'), ' +same number as the hoodie');
assert.equal(sameNumberNote(null), '');
assert.equal(sameNumberAsFromNotes('Printful dropship +same number as the hoodie'), 'hoodie');
assert.equal(sameNumberAsFromNotes(`Printful dropship ${MONTHLY_NOTE} +same number as the long sleeve\nGift note: hi`), 'long sleeve');
assert.equal(sameNumberAsFromNotes('Printful dropship +same number as the one-piece'), 'one-piece');
assert.equal(sameNumberAsFromNotes('Printful dropship'), null);
assert.equal(sameNumberAsFromNotes('Printful dropship\nGift note: +same number as the hoodie'), null);
assert.equal(sameNumberAsFromNotes(null), null);
assert.ok(notesSayMonthly(`Printful dropship ${MONTHLY_NOTE} +same number as the hoodie`));
// Its slip says it is the same kid and promises the order's one letter, not a second.
const sharedSlip = packingSlipMessage('sticker', { where: 'on it', sameNumberAs: 'hoodie' });
assert.match(sharedSlip, /Same kid as your hoodie\. Your order comes with one letter to them and one back\./);
assert.doesNotMatch(sharedSlip, /Your sticker comes with one letter/);
assert.match(sharedSlip, /\$25 a month is how you stay\./);
assert.doesNotMatch(sharedSlip, EM_DASH);
// When the piece it follows started the $25 a month, the sticker thanks the sponsor too.
const sharedSponsorSlip = packingSlipMessage('sticker', { where: 'on it', sameNumberAs: 'hoodie', sponsoring: true });
assert.match(sharedSponsorSlip, /Your \$25 a month is already going to them\./);
assert.doesNotMatch(sharedSponsorSlip, /how you stay|one letter/);
// A piece on its own number is unchanged.
assert.equal(packingSlipMessage('sticker', { where: 'on it', sameNumberAs: null }), packingSlipMessage('sticker', { where: 'on it' }));
// The shipped email, the same three ways.
const sharedMail = shippedEmail({ name: 'Ronna', productId: 'sticker', sameNumberAs: 'hoodie' }).html;
assert.match(sharedMail, /Your sticker carries the same number as your hoodie, so it is the same kid\. Your order comes with one letter to them and one letter back\./);
assert.doesNotMatch(sharedMail, /Your sticker comes with one letter/);
const sharedSponsorMail = shippedEmail({ name: 'Ronna', productId: 'sticker', sameNumberAs: 'hoodie', sponsoring: true }).html;
assert.match(sharedSponsorMail, /already sponsoring them/);
assert.doesNotMatch(sharedSponsorMail, /one letter to them|how you stay/);
assert.equal(shippedEmail({ name: 'Ronna', productId: 'sticker' }).html, shippedEmail({ name: 'Ronna', productId: 'sticker', sameNumberAs: null }).html);
assert.doesNotMatch(noStyles(sharedMail), EM_DASH);


// ── Reorder: another shirt with a number the buyer already holds.
// Printed at Printful with that number. No reveal, no letter, no ask.
{
  const notes = `Printful dropship ${REORDER_NOTE}: sponsor BAN-1 ordered another shirt with their own #412. Same number, same kid.`;
  assert.equal(notesSayReorder(notes), true);
  assert.equal(notesSayReorder('Printful dropship +monthly'), false);
  // The old hand-pressed reorder rows are not marked, and a gift note cannot fake it.
  assert.equal(notesSayReorder('Portal reorder — sponsor BAN-1 reordering with their existing #41.'), false);
  assert.equal(notesSayReorder(`Printful dropship\nGift note: ${REORDER_NOTE}`), false);
  assert.equal(notesSayReorder(null), false);

  const slip = packingSlipMessage('shirt', { reorder: true });
  assert.match(slip, /^Same Number\. Same kid\./);
  assert.match(slip, /the one you already hold/);
  assert.match(slip, /beanumber\.org/);
  assert.doesNotMatch(slip, /letter/i);
  assert.doesNotMatch(slip, /\$25/);
  assert.doesNotMatch(slip, /waiting to meet you/);
  assert.doesNotMatch(slip, EM_DASH);
  assert.ok(slip.length <= PACKING_SLIP_MAX, 'the reorder slip fits Printful');

  const r = shippedEmail({ name: 'Ronna Smith', productId: 'onyx', size: 'M', trackingUrl: 'https://t.example/2', carrier: 'USPS', reorder: true });
  assert.equal(r.subject, 'Your shirt shipped.');
  assert.match(r.html, /Hey Ronna,/);
  assert.match(r.html, /on its way with USPS/);
  assert.match(r.html, /the same one you already hold/);
  assert.match(r.html, /href="https:\/\/t\.example\/2"/);
  assert.doesNotMatch(r.html, /When it arrives/);
  assert.doesNotMatch(noStyles(r.html), /letter/i);
  assert.doesNotMatch(r.html, /\$25/);
  assert.doesNotMatch(noStyles(r.html), /#\d/, 'the shipped email never names the number');
  assert.doesNotMatch(noStyles(r.html), EM_DASH);
  // A youth size still gets Kevin's note to the kid wearing it.
  assert.match(shippedEmail({ name: 'Ronna', productId: 'sky', size: 'Youth M', reorder: true }).html, /For the kid wearing it/);

  const c = shirtConfirmationEmail(
    { email: 'r@example.com', name: 'Ronna Smith', shirtName: 'Onyx', shirtColor: 'Onyx', shirtSize: 'M', amount: 25, isPortalRepeat: true, shirtNumber: 412, childDisplayName: 'Rose', printful: true },
    'https://www.beanumber.org'
  );
  assert.equal(c.subject, 'Your reorder is being made (#412).');
  assert.match(c.html, /being printed right now/);
  assert.match(c.html, /<strong>#412<\/strong> printed on the back/);
  assert.doesNotMatch(c.html, /screen-printing it by hand/);
  assert.doesNotMatch(c.html, /letter that comes with it/);
  assert.doesNotMatch(c.html, /A note from me while you wait/);
}

console.log('shipped-email: ok');
