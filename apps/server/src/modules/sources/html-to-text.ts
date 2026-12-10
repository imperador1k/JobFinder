// Names of the characters 160 to 255, in order.
const LATIN_1 = (
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro ' +
  'para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil ' +
  'Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave ' +
  'Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml ' +
  'igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute ' +
  'thorn yuml'
).split(' ');

const NAMED = new Map<string, string>([
  ...LATIN_1.map((name, index) => [name, String.fromCharCode(160 + index)] as const),
  ...Object.entries({
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’',
    ldquo: '“', rdquo: '”', bull: '•', hellip: '…', euro: '€', trade: '™',
  }),
]);

function decodeEntity(entity: string, body: string): string {
  if (!body.startsWith('#')) return NAMED.get(body) ?? entity;
  const code = /^#x/i.test(body) ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
}

/** Some listings have their HTML encoded twice, so one conversion gives HTML again. */
const STILL_HTML = /<\/(?:p|div|ul|ol|li|strong|h[1-6])>/i;

const INVISIBLE = new RegExp(`[${String.fromCodePoint(0xad, 0x200b, 0x2060, 0xfeff)}]`, 'g');
/** The bullet of the Symbol font, from text pasted from Word. */
const WORD_BULLET = String.fromCodePoint(0xf0b7);

/** Readable plain text from the simple HTML of job listings. The result is text: escape it when showing it. */
export function htmlToText(html: string): string {
  const text = convert(html);
  return STILL_HTML.test(text) ? convert(text) : text;
}

function convert(html: string): string {
  return html
    .replace(/<(script|style)\b[^<>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<li\b[^<>]*>/gi, '\n- ')
    .replace(/<br\b[^<>]*>|<\/(?:p|div|ul|ol|h[1-6])>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,9});/gi, decodeEntity)
    .replace(INVISIBLE, '')
    .replaceAll(WORD_BULLET, '•')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
