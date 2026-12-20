// L061-sprintf: Go's integer and rune verbs over a bigint (an int64 argument arrives as
// one too), and the strconv quoting %q and %#U need. The sign is the caller's; the body
// here carries any # prefix, so zero padding can be laid between prefix and digits.

const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const SHORT_ESCAPES = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 92: '\\\\' };

/** Whether Go's strconv.IsPrint holds for the code point (the ASCII space counts). */
export function isPrint(cp) {
  if (cp === 0x20) return true;
  if (cp < 0x20 || cp === 0x7f) return false;
  return PRINTABLE.test(String.fromCodePoint(cp));
}

const hex = (n, width) => n.toString(16).padStart(width, '0');

// One rune inside quotes, Go's strconv.appendEscapedRune: the short escapes, the quote
// itself escaped, a printable rune as itself (ASCII only when ascii), else \x, \u or \U.
function escapedRune(cp, quote, ascii) {
  if (cp === quote) return `\\${String.fromCodePoint(cp)}`;
  if (SHORT_ESCAPES[cp] !== undefined) return SHORT_ESCAPES[cp];
  if (isPrint(cp) && (!ascii || cp < 0x80)) return String.fromCodePoint(cp);
  if (cp < 0x80) return `\\x${hex(cp, 2)}`;
  if (cp > 0xffff) return `\\U${hex(cp, 8)}`;
  return `\\u${hex(cp, 4)}`;
}

/** Go's strconv.Quote (ascii false) or QuoteToASCII (ascii true, the %+q form). */
export function quoteString(s, ascii) {
  let out = '"';
  for (const ch of s) out += escapedRune(ch.codePointAt(0), 34, ascii);
  return `${out}"`;
}

/** Go's strconv.QuoteRune / QuoteRuneToASCII: the rune in single quotes. */
export function quoteRune(cp, ascii) {
  return `'${escapedRune(cp, 39, ascii)}'`;
}

/** Whether Go's strconv.CanBackquote holds: no backquote, no control but tab, all printable. */
export function canBackquote(s) {
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp === 0x60 || cp === 0x7f) return false;
    if (cp < 0x20 && cp !== 0x09) return false;
    if (cp !== 0x09 && cp !== 0x00ad && cp !== 0x2028 && cp !== 0x2029 && !isPrint(cp)) return false;
  }
  return true;
}

const BASES = { b: 2, o: 8, O: 8, d: 10, x: 16, X: 16, v: 10 };
const PREFIXES = { b: '0b', o: '0', O: '0o', x: '0x', X: '0X' };

/**
 * The unsigned body of an integer verb (v d b o O x X) for |value|: digits in the base,
 * precision as a minimum digit count (precision 0 of zero is no digits at all), and the
 * # prefix. %O always carries 0o and # adds the leading zero of %#o beside it. Null for
 * a verb that is not an integer verb.
 */
export function intBody(value, verb, prec, sharp, big = false) {
  const base = BASES[verb];
  if (base === undefined) return null;
  const mag = value < 0n ? -value : value;
  let digits = mag.toString(base);
  if (verb === 'X') digits = digits.toUpperCase();
  if (prec !== undefined) {
    if (prec === 0 && mag === 0n) digits = '';
    else digits = digits.padStart(prec, '0');
  }
  let prefix = '';
  if (digits === '') prefix = '';
  else if (verb === 'O') {
    prefix = '0o';
    if (sharp && !big && !digits.startsWith('0')) digits = `0${digits}`;
  }
  else if (sharp && verb === 'o') prefix = digits.startsWith('0') ? '' : '0';
  else if (sharp) prefix = PREFIXES[verb] ?? '';
  return { prefix, digits };
}

/** The rune a %c prints: the code point itself, U+FFFD outside the valid range. */
export function runeChar(value) {
  if (value < 0n || value > 0x10ffffn) return '\uFFFD';
  const cp = Number(value);
  if (cp >= 0xd800 && cp <= 0xdfff) return '\uFFFD';
  return String.fromCodePoint(cp);
}

/** The %U body: U+XXXX of the value read as uint64, %#U adding the quoted rune when printable. */
export function unicodeBody(value, sharp, prec) {
  const u = BigInt.asUintN(64, value);
  let out = `U+${u.toString(16).toUpperCase().padStart(Math.max(prec ?? 4, 4), '0')}`;
  if (sharp && u <= 0x10ffffn && isPrint(Number(u))) out += ` ${quoteRune(Number(u), false)}`;
  return out;
}
