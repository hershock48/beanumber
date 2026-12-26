/**
 * A kid's extra photos: the ones the campus adds alongside a report
 * card or a letter.
 *
 * They live in children.photo_urls as plain file addresses, oldest
 * first. The main photo (children.profile_photo_url) is the one the
 * public sees on the kid's page. These are different: only the kid's
 * sponsor and the person holding the number see them, the same people
 * who see report cards and letters. That is why the campus can add
 * them without waiting for a review, and the main photo still waits.
 *
 * Everything here is plain data in, plain data out, so the upload
 * route, the remove route, the kid's page and the tests share one
 * reading of the list.
 */

/** The most extra photos one kid keeps. */
export const MAX_MORE_PHOTOS = 30;

/**
 * The stored list as clean addresses, oldest first: https only, no
 * repeats, and never the main photo (older uploads stored the main
 * photo in both places).
 */
export function morePhotosOf(raw: unknown, mainUrl?: string | null): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    const url =
      typeof entry === 'string'
        ? entry
        : entry && typeof entry === 'object' && typeof (entry as { url?: unknown }).url === 'string'
          ? (entry as { url: string }).url
          : '';
    if (!/^https:\/\//i.test(url)) continue;
    if (mainUrl && url === mainUrl) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

/** Newest first, the order the kid's page shows them in. */
export function morePhotosNewestFirst(raw: unknown, mainUrl?: string | null): string[] {
  return morePhotosOf(raw, mainUrl).reverse();
}

/** True when the kid has no room for another extra photo. */
export function morePhotosFull(raw: unknown, mainUrl?: string | null): boolean {
  return morePhotosOf(raw, mainUrl).length >= MAX_MORE_PHOTOS;
}

/**
 * The list with one more photo on the end. Adding a photo that is
 * already there changes nothing. A full list refuses.
 */
export function withPhotoAdded(
  raw: unknown,
  url: string,
  mainUrl?: string | null
): { ok: true; next: string[] } | { ok: false; reason: 'full' } {
  const current = morePhotosOf(raw, mainUrl);
  if (current.includes(url)) return { ok: true, next: current };
  if (current.length >= MAX_MORE_PHOTOS) return { ok: false, reason: 'full' };
  return { ok: true, next: [...current, url] };
}

/**
 * The list without one photo, matched by its whole address. An
 * address that is not in the list leaves it as it was.
 */
export function withoutPhoto(raw: unknown, url: string): { next: string[]; removed: boolean } {
  const current = morePhotosOf(raw);
  const next = current.filter(u => u !== url);
  return { next, removed: next.length !== current.length };
}

export interface StoredFile {
  url: string;
  filename: string;
  size?: number;
  type?: string;
}

/** A report card or letter list without one file, matched by its whole address. */
export function withoutFile(raw: unknown, url: string): { next: StoredFile[]; removed: boolean } {
  const current = (Array.isArray(raw) ? raw : []).filter(
    (f): f is StoredFile => !!f && typeof f === 'object' && typeof (f as StoredFile).url === 'string'
  );
  const next = current.filter(f => f.url !== url);
  return { next, removed: next.length !== current.length };
}

/**
 * When a file went up. Every upload is stored as
 * `<kind>/<kid>/<time>-<name>`, so the time is in the address.
 */
export function photoAddedAt(url: string): Date | null {
  const m = /\/(\d{13})-[^/]*$/.exec(url.split('?')[0]);
  if (!m) return null;
  const d = new Date(Number(m[1]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "December 2026", for the label under a photo. Empty when unknown. */
export function photoAddedLabel(url: string): string {
  const d = photoAddedAt(url);
  if (!d) return '';
  return d.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/**
 * One row per person. A sponsor with two sponsorships of the same kid
 * is one person and gets one email, not two.
 */
export function distinctRecipients<T extends { sponsorEmail: string | null }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const key = (row.sponsorEmail || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

/**
 * Who may take a file off a kid's record. Kevin can remove anything.
 * The campus can remove what only a sponsor or number holder sees
 * (extra photos, report cards, letters), so a wrong upload can be
 * fixed on the spot. The main photo is the public one and stays
 * Kevin's.
 */
export function mayRemove(
  role: 'admin' | 'simon' | null,
  kind: 'photo' | 'main_photo' | 'report_card' | 'letter'
): boolean {
  if (role === 'admin') return true;
  if (role === 'simon') return kind !== 'main_photo';
  return false;
}
