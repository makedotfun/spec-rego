// Go's strconv.Quote family for sprintf's %q, %c and %U (strconv/quote.go, isprint.go, utf8): Open Policy Agent's
// fmt calls the Go standard library; sprintf reproduces its answers, so this leaf carries the quoting rules itself.

const HEX = '0123456789abcdef';
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S} ]$/u;

/** strconv.IsPrint: categories L, M, N, P, S and the ASCII space, with Go's Latin-1 fast path. */
export function isPrintRune(cp) {
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp <= 0xff) return cp >= 0xa1 && cp !== 0xad;
  if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return false;
  return PRINTABLE.test(String.fromCodePoint(cp));
}

/** utf8.ValidRune. */
function validRune(cp) {
  return cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);
}

function hex4(cp, digits) {
  let out = '';
  for (let s = (digits - 1) * 4; s >= 0; s -= 4) out += HEX[Math.floor(cp / 2 ** s) & 0xf];
  return out;
}

/** appendEscapedRune: the escape of one rune inside a quoted string or rune literal. */
function escapedRune(cp, quote, asciiOnly) {
  if (cp === quote || cp === 0x5c) return `\\${String.fromCodePoint(cp)}`;
  if (asciiOnly ? cp < 0x80 && isPrintRune(cp) : isPrintRune(cp)) return String.fromCodePoint(cp);
  switch (cp) {
    case 0x07:
      return '\\a';
    case 0x08:
      return '\\b';
    case 0x0c:
      return '\\f';
    case 0x0a:
      return '\\n';
    case 0x0d:
      return '\\r';
    case 0x09:
      return '\\t';
    case 0x0b:
      return '\\v';
    default:
      break;
  }
  if (cp < 0x20 || cp === 0x7f) return `\\x${HEX[cp >> 4]}${HEX[cp & 0xf]}`;
  const r = validRune(cp) ? cp : 0xfffd;
  return r < 0x10000 ? `\\u${hex4(r, 4)}` : `\\U${hex4(r, 8)}`;
}

/** strconv.Quote / QuoteToASCII. */
export function quoteString(s, asciiOnly) {
  let out = '"';
  for (const ch of s) out += escapedRune(ch.codePointAt(0), 0x22, asciiOnly);
  return `${out}"`;
}

/** strconv.QuoteRune / QuoteRuneToASCII. */
export function quoteRune(cp, asciiOnly) {
  const r = validRune(cp) ? cp : 0xfffd;
  return `'${escapedRune(r, 0x27, asciiOnly)}'`;
}

/** strconv.CanBackquote: no control characters other than tab, no backquote, no BOM. */
export function canBackquote(s) {
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp === 0xfeff) return false;
    if (cp < 0x80 && ((cp < 0x20 && cp !== 0x09) || cp === 0x60 || cp === 0x7f)) return false;
  }
  return true;
}

/** utf8.AppendRune with the replacement rune for an invalid code point. */
export function runeText(cp) {
  return String.fromCodePoint(validRune(cp) ? cp : 0xfffd);
}
