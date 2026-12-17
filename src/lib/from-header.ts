/**
 * The From line of an email, with the name an inbox shows.
 *
 * Until 2026-12-17 the Gmail path sent the bare address, so every
 * "Kevin at Be A Number" in the code was dropped and buyers saw only
 * kevin@beanumber.org. Pure, so tests can load it.
 */
export function fromHeader(email: string, name?: string | null): string {
  const clean = (name || '').replace(/[\r\n]+/g, ' ').trim();
  if (!clean) return email;
  // RFC 2047 for anything outside plain ASCII, else a quoted name.
  const shown = /[^\x20-\x7E]/.test(clean)
    ? `=?UTF-8?B?${Buffer.from(clean, 'utf-8').toString('base64')}?=`
    : `"${clean.replace(/(["\\])/g, '\\$1')}"`;
  return `${shown} <${email}>`;
}
