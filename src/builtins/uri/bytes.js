// L072-uri helpers: Go strings are bytes, so a URI is worked on as a "byte string" (one character per byte, its
// code the byte) and only turned back into a JavaScript string for a component's value. Percent-decoding can make
// bytes that are not UTF-8; Go's JSON writing puts U+FFFD in place of each such byte, and fromBytes does the same.
// quoteBytes is Go's strconv.Quote over bytes, which writes an invalid byte as \xNN. The behaviour follows Go's
// net/url and strconv (BSD-3-Clause, The Go Authors); the code here is this leaf's own.

/** A URI parse failure whose message is the inner error Go's net/url reports (without `parse "<url>":`). */
export class UriError extends Error {}

/** The UTF-8 bytes of `s` as a byte string. */
export function toBytes(s) {
  let out = '';
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out += String.fromCharCode(cp);
    else if (cp < 0x800) out += String.fromCharCode(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out += String.fromCharCode(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      out += String.fromCharCode(
        0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return out;
}

// One UTF-8 sequence at byte `i` of the byte string `s`: {cp, len} for a valid encoding (no overlong form, no
// surrogate, nothing past U+10FFFF), else null, as Go's utf8.DecodeRune refuses it and steps one byte.
function decodeAt(s, i) {
  const b = s.charCodeAt(i);
  if (b < 0x80) return { cp: b, len: 1 };
  const cont = (j) => (j < s.length ? s.charCodeAt(j) : -1);
  const ok = (c, lo, hi) => c >= lo && c <= hi;
  if (ok(b, 0xc2, 0xdf) && ok(cont(i + 1), 0x80, 0xbf)) {
    return { cp: ((b & 0x1f) << 6) | (cont(i + 1) & 0x3f), len: 2 };
  }
  if (ok(b, 0xe0, 0xef)) {
    const lo = b === 0xe0 ? 0xa0 : 0x80;
    const hi = b === 0xed ? 0x9f : 0xbf;
    if (ok(cont(i + 1), lo, hi) && ok(cont(i + 2), 0x80, 0xbf)) {
      return { cp: ((b & 0x0f) << 12) | ((cont(i + 1) & 0x3f) << 6) | (cont(i + 2) & 0x3f), len: 3 };
    }
  }
  if (ok(b, 0xf0, 0xf4)) {
    const lo = b === 0xf0 ? 0x90 : 0x80;
    const hi = b === 0xf4 ? 0x8f : 0xbf;
    if (ok(cont(i + 1), lo, hi) && ok(cont(i + 2), 0x80, 0xbf) && ok(cont(i + 3), 0x80, 0xbf)) {
      const cp = ((b & 0x07) << 18) | ((cont(i + 1) & 0x3f) << 12) | ((cont(i + 2) & 0x3f) << 6) |
        (cont(i + 3) & 0x3f);
      return { cp, len: 4 };
    }
  }
  return null;
}

/** The byte string `s` as a JavaScript string, each byte that is no valid UTF-8 becoming U+FFFD. */
export function fromBytes(s) {
  let out = '';
  for (let i = 0; i < s.length;) {
    const d = decodeAt(s, i);
    if (d === null) {
      out += '�';
      i += 1;
    } else {
      out += String.fromCodePoint(d.cp);
      i += d.len;
    }
  }
  return out;
}

const SHORT = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' };
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const hex = (n, width) => n.toString(16).padStart(width, '0');

/** The byte string `s` in double quotes as Go's strconv.Quote writes that string of bytes. */
export function quoteBytes(s) {
  let out = '"';
  for (let i = 0; i < s.length;) {
    const d = decodeAt(s, i);
    if (d === null) {
      out += `\\x${hex(s.charCodeAt(i), 2)}`;
      i += 1;
      continue;
    }
    i += d.len;
    const ch = String.fromCodePoint(d.cp);
    if (SHORT[d.cp] !== undefined) out += SHORT[d.cp];
    else if (d.cp === 0x20 || (d.cp > 0x20 && d.cp < 0x7f)) out += ch;
    else if (d.cp < 0x80) out += `\\x${hex(d.cp, 2)}`;
    else if (PRINTABLE.test(ch)) out += ch;
    else out += d.cp > 0xffff ? `\\U${hex(d.cp, 8)}` : `\\u${hex(d.cp, 4)}`;
  }
  return `${out}"`;
}
