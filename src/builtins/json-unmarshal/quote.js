// L067-json-unmarshal: characters as Go writes them in a JSON error message. A character of the text is shown the way
// encoding/json shows it ('x', '\t', '\x00', '\u2028', a printable character as itself); a bad escape sequence is
// shown as its bytes, between backquotes when they print plainly, else as a Go quoted string ("\\\xc3").

const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S} ]$/u;
const SPACE = /^\s$/u;
const SHORT = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' };

const hex = (n, width) => n.toString(16).padStart(width, '0');

/** Whether Go's unicode.IsPrint holds for the code point `cp`. */
const isPrint = (cp) => PRINTABLE.test(String.fromCodePoint(cp));

/** The code point `cp` as Go's strconv.Quote writes it inside its double quotes. */
function quoteRune(cp) {
  if (cp === 0x5c) return '\\\\';
  if (cp === 0x22) return '\\"';
  if (isPrint(cp)) return String.fromCodePoint(cp);
  if (SHORT[cp] !== undefined) return SHORT[cp];
  if (cp < 0x20 || cp === 0x7f) return `\\x${hex(cp, 2)}`;
  return cp < 0x10000 ? `\\u${hex(cp, 4)}` : `\\U${hex(cp, 8)}`;
}

/** The character at code point `cp` as encoding/json quotes it in "invalid character ..." messages. */
export function charText(cp) {
  if (cp === 0x27) return "'\\''";
  if (cp === 0x22) return "'\"'";
  return `'${quoteRune(cp)}'`;
}

/** The UTF-8 bytes of the string `s`. */
export function utf8(s) {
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

// The length of the UTF-8 sequence led by the byte `b` (0: not a lead byte).
function seqLength(b) {
  if (b < 0x80) return 1;
  if (b >= 0xc2 && b < 0xe0) return 2;
  if (b >= 0xe0 && b < 0xf0) return 3;
  return b >= 0xf0 && b < 0xf5 ? 4 : 0;
}

/** The runes of the bytes `bytes`, as Go reads them: a byte that starts no whole sequence is {byte}. */
function runesOf(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; ) {
    const n = seqLength(bytes[i]);
    const tail = bytes.slice(i + 1, i + n);
    if (n === 0 || tail.length < n - 1 || tail.some((b) => (b & 0xc0) !== 0x80)) {
      out.push({ byte: bytes[i] });
      i += 1;
      continue;
    }
    let cp = n === 1 ? bytes[i] : bytes[i] & (0xff >> (n + 1));
    for (const b of tail) cp = (cp << 6) | (b & 0x3f);
    out.push({ cp });
    i += n;
  }
  return out;
}

const plain = (r) => r.cp !== undefined && r.cp !== 0x60 && isPrint(r.cp) && !SPACE.test(String.fromCodePoint(r.cp));

/** The bad escape sequence `bytes` (its backslash first) as encoding/json words its error. */
export function escapeText(bytes) {
  const runes = runesOf(bytes);
  if (runes.every(plain)) return `\`${runes.map((r) => String.fromCodePoint(r.cp)).join('')}\``;
  return `"${runes.map((r) => (r.cp === undefined ? `\\x${hex(r.byte, 2)}` : quoteRune(r.cp))).join('')}"`;
}
