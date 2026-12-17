/**
 * Pictures of the kid that go with their penpal reply (2026-12-17).
 *
 * The campus adds them next to the scanned letter, or later from the
 * saved reply. They live in the reply row's `attachments` column, the
 * same shape sponsors' photos use on their own notes.
 *
 * Every picture goes through POST /api/admin/messages/[id]/kid-picture
 * first, which re-saves it without the phone's location. Only addresses
 * from that folder are accepted here, so an untouched phone photo can't
 * end up on a sponsor's page.
 */

export const MAX_KID_PICTURES = 3;
export const KID_PICTURE_FOLDER = 'penpal-pictures';

export type KidPicturesResult =
  | { ok: true; pictures: string[] }
  | { ok: false; error: string };

export function cleanKidPictures(raw: unknown): KidPicturesResult {
  if (raw === undefined || raw === null) return { ok: true, pictures: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'The pictures came through wrong. Add them again.' };
  }
  const pictures: string[] = [];
  for (const item of raw) {
    const url = typeof item === 'string' ? kidPictureUrl(item) : null;
    if (!url) {
      return { ok: false, error: "One of the pictures didn't upload right. Remove it and add it again." };
    }
    if (!pictures.includes(url)) pictures.push(url);
  }
  if (pictures.length > MAX_KID_PICTURES) {
    return { ok: false, error: `Up to ${MAX_KID_PICTURES} pictures per reply.` };
  }
  return { ok: true, pictures };
}

function kidPictureUrl(value: string): string | null {
  try {
    const u = new URL(value.trim());
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return u.pathname.includes(`/${KID_PICTURE_FOLDER}/`) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Where the file sits in storage, so a removed picture can be deleted. */
export function kidPicturePath(url: string): string | null {
  const at = url.indexOf(`/${KID_PICTURE_FOLDER}/`);
  return at < 0 ? null : decodeURIComponent(url.slice(at + 1).split(/[?#]/)[0]);
}

/** The saved list. The driver hands jsonb back parsed or as text. */
export function savedPictures(raw: unknown): Array<{ url: string; uploadedAt: string }> {
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.isArray(list) ? list.filter(p => typeof p?.url === 'string') : [];
}
