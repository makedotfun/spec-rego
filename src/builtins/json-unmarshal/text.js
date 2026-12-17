// L067-json-unmarshal: the syntax error texts of Go's encoding/json (v2 error rendering),
// copyright The Go Authors (BSD), used by json-unmarshal/parse.js.
//
// Go writes a single rune with strconv.QuoteRune ('...'): short escapes, printable runes as
// themselves (the single quote escaped), other ASCII as \xNN, other BMP runes as \uNNNN and the
// rest as \UNNNNNNNN. An invalid escape sequence is shown raw in backticks unless it holds a
// backtick, whitespace, a replacement rune, an invalid UTF-8 byte or a non-printable rune, when
// strconv.Quote (or QuoteRune for one rune) is used. Bytes are handled as UTF-8.

const SHORT_RUNE = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 39: "\\'", 92: '\\\\' };
const SHORT_QUOTE = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' };
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S} ]$/u;

const hex = (n, width) => n.toString(16).padStart(width, '0');

/** UTF-8 bytes of `str`; a lone surrogate becomes U+FFFD. */
export function encodeUtf8(str) {
  const out = [];
  for (const ch of str) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp > 0xffff) {
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else if (cp > 0x7ff) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else if (cp > 0x7f) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else {
      out.push(cp);
    }
  }
  return out;
}

/** One UTF-8 rune at `at`: [codePoint, size]; an invalid byte is U+FFFD of size 1. */
const isCont = (bytes, at) => at < bytes.length && (bytes[at] & 0xc0) === 0x80;

function decodeThree(bytes, at, b0) {
  if (at + 2 >= bytes.length) return [0xfffd, 1];
  const b1 = bytes[at + 1];
  const b2 = bytes[at + 2];
  const lo = b0 === 0xe0 ? 0xa0 : 0x80;
  const hi = b0 === 0xed ? 0x9f : 0xbf;
  if ((b1 & 0xc0) !== 0x80 || b1 < lo || b1 > hi || (b2 & 0xc0) !== 0x80) return [0xfffd, 1];
  return [((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f), 3];
}

function decodeFour(bytes, at, b0) {
  if (at + 3 >= bytes.length) return [0xfffd, 1];
  const b1 = bytes[at + 1];
  const b2 = bytes[at + 2];
  const b3 = bytes[at + 3];
  const lo = b0 === 0xf0 ? 0x90 : 0x80;
  const hi = b0 === 0xf4 ? 0x8f : 0xbf;
  if ((b1 & 0xc0) !== 0x80 || b1 < lo || b1 > hi) return [0xfffd, 1];
  if ((b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) return [0xfffd, 1];
  const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
  return [cp, 4];
}

export function decodeRune(bytes, at) {
  const b0 = bytes[at];
  if (b0 < 0x80) return [b0, 1];
  if (b0 < 0xc2 || b0 > 0xf4) return [0xfffd, 1];
  if (b0 <= 0xdf) {
    if (!isCont(bytes, at + 1)) return [0xfffd, 1];
    return [((b0 & 0x1f) << 6) | (bytes[at + 1] & 0x3f), 2];
  }
  if (b0 <= 0xef) return decodeThree(bytes, at, b0);
  return decodeFour(bytes, at, b0);
}

export function bytesToString(bytes) {
  let out = '';
  let at = 0;
  while (at < bytes.length) {
    const [cp, size] = decodeRune(bytes, at);
    out += String.fromCodePoint(cp);
    at += size;
  }
  return out;
}

export function isPrintCodePoint(cp) {
  if (cp === 0x20) return true;
  if (cp > 0x20 && cp < 0x7f) return true;
  if (cp < 0x20 || cp === 0x7f) return false;
  return PRINTABLE.test(String.fromCodePoint(cp));
}

function escapeRune(cp, short) {
  if (short[cp] !== undefined) return short[cp];
  if (isPrintCodePoint(cp)) return String.fromCodePoint(cp);
  if (cp < 0x80) return `\\x${hex(cp, 2)}`;
  if (cp < 0x10000) return `\\u${hex(cp, 4)}`;
  return `\\U${hex(cp, 8)}`;
}

export function quoteRune(ch) {
  return escapeRune(ch.codePointAt(0), SHORT_RUNE);
}

/** `invalid character '<rune>' <where>`. */
export function invalidCharacter(ch, where) {
  return `invalid character '${quoteRune(ch)}' ${where}`;
}

/** Go strconv.Quote over raw UTF-8 bytes (invalid bytes as \xNN). */
function quoteBytes(bytes) {
  let out = '"';
  let at = 0;
  while (at < bytes.length) {
    const [cp, size] = decodeRune(bytes, at);
    if (cp === 0xfffd && size === 1) out += `\\x${hex(bytes[at], 2)}`;
    else out += escapeRune(cp, SHORT_QUOTE);
    at += size;
  }
  return `${out}"`;
}

/** `invalid escape sequence <what> in string`, rendered as Go's jsonwire.InvalidTextError. */
export function invalidEscape(bytes) {
  const runes = [];
  let at = 0;
  while (at < bytes.length) {
    const [cp, size] = decodeRune(bytes, at);
    runes.push([cp, size]);
    at += size;
  }
  const needEscape = runes.some(([cp]) => cp === 0x60 || cp === 0xfffd || /\s/u.test(String.fromCodePoint(cp)) || !isPrintCodePoint(cp));
  if (runes.length === 1) {
    const [cp, size] = runes[0];
    if (cp === 0xfffd && size === 1) return `invalid escape sequence '\\x${hex(bytes[0], 2)}' in string`;
    return `invalid escape sequence '${quoteRune(String.fromCodePoint(cp))}' in string`;
  }
  if (needEscape) return `invalid escape sequence ${quoteBytes(bytes)} in string`;
  return `invalid escape sequence \`${bytesToString(bytes)}\` in string`;
}

export class JsonSyntaxError {
  constructor(message) {
    this.message = message;
  }
}
