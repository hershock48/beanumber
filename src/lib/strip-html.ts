/**
 * HTML to one line of plain text: the text copy that travels with every
 * email, which phones and inboxes also use for the line under the
 * subject. Until 2026-12-17 it left HTML codes in, so that line read
 * "Go to Abigail&rsquo;s page".
 */
const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  middot: '·',
  bull: '•',
  rarr: '→',
  larr: '←',
  copy: '©',
  times: '×',
  cent: '¢',
  eacute: 'é',
  zwnj: '',
};

function decode(code: string, whole: string): string {
  if (code[0] !== '#') return NAMED[code] ?? whole;
  const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
}

export function stripHtml(html: string): string {
  return (
    html
      .replace(/<(style|script|title)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      // A line break or the edge of a block separates words.
      .replace(/<\/?(br|p|div|h[1-6]|li|tr|td|table)\b[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, '')
      // Codes last and in one pass, so "&amp;lt;" ends as "&lt;".
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => decode(code, whole))
      .replace(/\s+/g, ' ')
      .trim()
  );
}
