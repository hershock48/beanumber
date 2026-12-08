import assert from 'node:assert/strict';
import { adminMakerLine } from '../src/lib/printful/orders-copy';

// Kevin's order email: one line per piece.
assert.equal(
  adminMakerLine({ piece: 'hoodie, Onyx, M', maker: 'printful', sent: { ok: true, status: 'draft', number: '0305' } }),
  'hoodie, Onyx, M: sent to Printful, number 0305. It is a draft there until you confirm it'
);
// Not a draft: no confirm note.
assert.equal(
  adminMakerLine({ piece: 'mug', maker: 'printful', sent: { ok: true, status: 'pending', number: '0306' } }),
  'mug: sent to Printful, number 0306'
);
// A failure says so in words the email can colour red, with the reason, trimmed to one line.
const failed = adminMakerLine({ piece: 'tee, Sky, L', maker: 'printful', sent: { ok: false, error: 'Printful 400:\n  bad   address' } });
assert.match(failed, /NOT sent to Printful \(Printful 400: bad address\)/);
assert.match(failed, /Retry it in the admin Printful tab/);
// No result at all is also a loud line, without claiming more than is known.
assert.match(adminMakerLine({ piece: 'tee, Sky, L', maker: 'printful', sent: null }), /: NOT confirmed at Printful\. Check the admin Printful tab/);
assert.match(failed, /: NOT /);
// A hand-made piece never claims Printful has it.
assert.equal(adminMakerLine({ piece: 'shirt, Onyx, M', maker: 'inhouse' }), 'shirt, Onyx, M: made by hand, not sent to Printful');
