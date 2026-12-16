// L067-json-unmarshal: Go's quoting in encoding/json's error messages. A bad character is named as
// strconv.QuoteRune names it ('x', '\t', '\x01', 'é', '\ufeff'); a bad escape sequence is named as
// fmt's %#q names the bytes the scanner took for it: backquoted when every rune of it is printable
// (Go's unicode.IsPrint, which no space, tab or DEL is) and none is a backquote, double-quoted with
// strconv.Quote's escapes otherwise, a byte that is no UTF-8 as \xNN.

const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const NAMED = new Map([
  [0x07, '\\a'], [0x08, '\\b'], [0x0c, '\\f'], [0x0a, '\\n'],
  [0x0d, '\\r'], [0x09, '\\t'], [0x0b, '\\v'],
]);

export const isPrintRune = (cp) => PRINTABLE.test(String.fromCodePoint(cp));

const hex = (n, width) => n.toString(16).padStart(width, '0');

/** The body of strconv.QuoteRune(cp), without the surrounding single quotes. */
function runeBody(cp) {
  if (NAMED.has(cp)) return NAMED.get(cp);
  if (cp === 0x5c) return '\\\\';
  if (cp === 0x27) return "\\'";
  if (isPrintRune(cp) || cp === 0x20) return String.fromCodePoint(cp);
  if (cp < 0x80) return `\\x${hex(cp, 2)}`;
  if (cp <= 0xffff) return `\\u${hex(cp, 4)}`;
  return `\\U${hex(cp, 8)}`;
}

/** quoteChar(cp): the rune as Go's scanner names it in `invalid character ...`. */
export const quoteChar = (cp) => `'${runeBody(cp)}'`;

/** The rune at byte offset `i` of the UTF-8 bytes `bs`, as [code point, byte length]; the bytes are
 * always well-formed here (they encode a Rego string), so no replacement case arises. */
export function runeAt(bs, i) {
  const b = bs[i];
  if (b < 0x80) return [b, 1];
  if (b < 0xe0) return [((b & 0x1f) << 6) | (bs[i + 1] & 0x3f), 2];
  if (b < 0xf0) return [((b & 0x0f) << 12) | ((bs[i + 1] & 0x3f) << 6) | (bs[i + 2] & 0x3f), 3];
  return [((b & 0x07) << 18) | ((bs[i + 1] & 0x3f) << 12) | ((bs[i + 2] & 0x3f) << 6) | (bs[i + 3] & 0x3f), 4];
}

/** Whether the byte slice decodes as UTF-8 runes that are all printable and none a backquote. */
function canBackquote(bs) {
  for (let i = 0; i < bs.length;) {
    const b = bs[i];
    if (b < 0x80) {
      if (b === 0x60 || !isPrintRune(b)) return false;
      i += 1;
      continue;
    }
    const len = b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4;
    if (i + len > bs.length) return false;
    for (let j = 1; j < len; j += 1) if ((bs[i + j] & 0xc0) !== 0x80) return false;
    const [cp] = runeAt(bs, i);
    if (!isPrintRune(cp)) return false;
    i += len;
  }
  return true;
}

/** strconv.Quote of the byte slice: double-quoted, a byte that starts no rune as \xNN. */
function doubleQuoted(bs) {
  let out = '"';
  for (let i = 0; i < bs.length;) {
    const b = bs[i];
    if (b === 0x22) { out += '\\"'; i += 1; continue; }
    if (b < 0x80) { out += b === 0x27 ? "'" : runeBody(b); i += 1; continue; }
    const len = b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4;
    let whole = i + len <= bs.length;
    for (let j = 1; whole && j < len; j += 1) whole = (bs[i + j] & 0xc0) === 0x80;
    if (!whole) { out += `\\x${hex(b, 2)}`; i += 1; continue; }
    const [cp] = runeAt(bs, i);
    out += runeBody(cp);
    i += len;
  }
  return `${out}"`;
}

/** quoteSequence(bs): the escape sequence's bytes as Go's scanner names them, backticks or quotes. */
export function quoteSequence(bs) {
  if (!canBackquote(bs)) return doubleQuoted(bs);
  let out = '`';
  for (let i = 0; i < bs.length;) {
    const [cp, len] = runeAt(bs, i);
    out += String.fromCodePoint(cp);
    i += len;
  }
  return `${out}\``;
}
