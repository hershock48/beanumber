import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { cleanKidPictures, kidPicturePath, savedPictures } from '../src/lib/kid-pictures';
import { cleanPicture } from '../src/lib/clean-picture';
import { campusMayOpen } from '../src/lib/admin-access';

const at = (n: number) =>
  `https://files.example.com/storage/v1/object/public/children-photos/penpal-pictures/abc/${n}-picture.jpg`;

test('no pictures is fine, and the same picture twice counts once', () => {
  assert.deepEqual(cleanKidPictures(undefined), { ok: true, pictures: [] });
  assert.deepEqual(cleanKidPictures([]), { ok: true, pictures: [] });
  assert.deepEqual(cleanKidPictures([at(1), at(1), at(2)]), { ok: true, pictures: [at(1), at(2)] });
});

test('three pictures at most', () => {
  assert.equal(cleanKidPictures([at(1), at(2), at(3)]).ok, true);
  assert.equal(cleanKidPictures([at(1), at(2), at(3), at(4)]).ok, false);
});

test('only pictures that went through our own upload are accepted', () => {
  for (const bad of [
    'https://files.example.com/children-photos/penpal-replies/abc/1-letter.jpg',
    'http://files.example.com/penpal-pictures/abc/1.jpg',
    'https://user:pass@files.example.com/penpal-pictures/abc/1.jpg',
    'javascript:alert(1)',
    '',
    42,
  ]) {
    assert.equal(cleanKidPictures([bad]).ok, false, String(bad));
  }
  assert.equal(cleanKidPictures(at(1)).ok, false);
});

test('a removed picture maps back to its file', () => {
  assert.equal(kidPicturePath(at(7)), 'penpal-pictures/abc/7-picture.jpg');
  assert.equal(kidPicturePath('https://files.example.com/penpal-replies/abc/1.jpg'), null);
});

test('the saved list reads the same parsed or as text', () => {
  const list = [{ url: at(1), uploadedAt: '2026-12-17T00:00:00.000Z' }];
  assert.deepEqual(savedPictures(list), list);
  assert.deepEqual(savedPictures(JSON.stringify(list)), list);
  assert.deepEqual(savedPictures(null), []);
  assert.deepEqual(savedPictures('not a list'), []);
});

test('a phone picture loses its location, stands upright and shrinks', async () => {
  const phone = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#a52' } })
    .withExif({
      IFD0: { Make: 'Phone' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '1/1 2/1 3/1', GPSLongitudeRef: 'E', GPSLongitude: '4/1 5/1 6/1' },
    })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  assert.ok((await sharp(phone).metadata()).exif, 'the test picture should start with phone data');

  const clean = await sharp(await cleanPicture(phone)).metadata();
  assert.equal(clean.exif, undefined);
  assert.equal(clean.orientation, undefined);
  assert.deepEqual([clean.width, clean.height, clean.format], [1067, 1600, 'jpeg']);
});

test('a file that is not a picture is refused', async () => {
  await assert.rejects(cleanPicture(Buffer.from('%PDF-1.4 not a picture')));
});

test('the campus login can add and remove pictures', () => {
  assert.equal(campusMayOpen('/api/admin/messages/abc/kid-picture'), true);
  assert.equal(campusMayOpen('/api/admin/messages/abc/pictures'), true);
});
