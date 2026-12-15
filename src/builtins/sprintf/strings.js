// L061-sprintf: strings as Go's fmt writes them (format.go fmtS, fmtSbx, fmtQ; strconv's quoting). A precision
// counts runes for %s and %q and bytes for %x; %q escapes what Go's strconv.IsPrint does not hold for.

const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S} ]$/u;
const SHORT = { 7: '\\a', 8: '\\b', 12: '\\f', 10: '\\n', 13: '\\r', 9: '\\t', 11: '\\v' };
const hex = (n, width) => n.toString(16).padStart(width, '0');

/** Go's unicode.IsPrint for the code point `cp`. */
export const isPrint = (cp) => PRINTABLE.test(String.fromCodePoint(cp));

/** The rune `cp` as strconv writes it between the quotes `quote`; non-ASCII escaped when `asciiOnly`. */
export function quoteRune(cp, quote, asciiOnly) {
  const ch = String.fromCodePoint(cp);
  if (ch === quote || ch === '\\') return `\\${ch}`;
  if (asciiOnly ? cp < 0x80 && isPrint(cp) : isPrint(cp)) return ch;
  if (SHORT[cp] !== undefined) return SHORT[cp];
  if (cp < 0x20 || cp === 0x7f) return `\\x${hex(cp, 2)}`;
  return cp < 0x10000 ? `\\u${hex(cp, 4)}` : `\\U${hex(cp, 8)}`;
}

/** strconv.Quote (or QuoteToASCII) of `s`. */
export function quote(s, asciiOnly) {
  let out = '"';
  for (const ch of s) out += quoteRune(ch.codePointAt(0), '"', asciiOnly);
  return `${out}"`;
}

/** strconv.CanBackquote of `s`. */
export function canBackquote(s) {
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp === 0xfeff || cp === 0x60 || cp === 0x7f || (cp < 0x20 && cp !== 9)) return false;
  }
  return true;
}

/** The UTF-8 bytes of `s`. */
function utf8(s) {
  const out = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return out;
}

// `s` cut to the precision's runes.
function truncate(f, s) {
  if (!f.precPresent) return s;
  return Array.from(s).slice(0, f.prec).join('');
}

/** %s */
export function fmtS(f, s) {
  f.pad(truncate(f, s));
}

/** %q, %+q, %#q */
export function fmtQ(f, s) {
  const t = truncate(f, s);
  if (f.sharp && canBackquote(t)) f.pad(`\`${t}\``);
  else f.pad(quote(t, f.plus));
}

// The width of `length` bytes in hex: two digits each, with # a 0x before each (spaced) or before all.
function hexWidth(f, length) {
  if (f.space) return (f.sharp ? 4 * length : 2 * length) + length - 1;
  return f.sharp ? 2 * length + 2 : 2 * length;
}

/** %x and %X of the bytes of `s`, the precision counting bytes. */
export function fmtSx(f, s, upper) {
  const bytes = utf8(s);
  const length = f.precPresent && f.prec < bytes.length ? f.prec : bytes.length;
  if (length <= 0) {
    if (f.widPresent) f.writePadding(f.wid);
    return;
  }
  const width = hexWidth(f, length);
  if (f.widPresent && f.wid > width && !f.minus) f.writePadding(f.wid - width);
  const prefix = upper ? '0X' : '0x';
  let out = f.sharp ? prefix : '';
  for (let i = 0; i < length; i += 1) {
    if (f.space && i > 0) out += f.sharp ? ` ${prefix}` : ' ';
    out += hex(bytes[i], 2);
  }
  f.write(upper ? out.toUpperCase() : out);
  if (f.widPresent && f.wid > width && f.minus) f.writePadding(f.wid - width);
}

/** A string `s` under `verb`; false when the verb is not one for strings. */
export function printString(f, s, verb) {
  if (verb === 'v') {
    if (f.sharpV) fmtQ(f, s);
    else fmtS(f, s);
  } else if (verb === 's') fmtS(f, s);
  else if (verb === 'x' || verb === 'X') fmtSx(f, s, verb === 'X');
  else if (verb === 'q') fmtQ(f, s);
  else return false;
  return true;
}
