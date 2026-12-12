// L071-urlquery's helpers: strings as UTF-8 bytes and back, as Go holds a string. Go's net/url escapes and unescapes
// bytes, so an escape may decode to bytes that are not UTF-8; Go then reads each byte of a bad sequence as U+FFFD
// (utf8.DecodeRune's one-byte RuneError), which is how such a string reaches a result.

/** The UTF-8 bytes of a well-formed string. */
export function utf8Bytes(s) {
  const out = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return out;
}

const cont = (b) => b !== undefined && (b & 0xc0) === 0x80;

/** The lead byte's sequence length and the allowed range of the second byte (Go's utf8 acceptance ranges). */
function leadOf(b) {
  if (b >= 0xc2 && b <= 0xdf) return [2, 0x80, 0xbf];
  if (b === 0xe0) return [3, 0xa0, 0xbf];
  if (b === 0xed) return [3, 0x80, 0x9f];
  if (b >= 0xe1 && b <= 0xef) return [3, 0x80, 0xbf];
  if (b === 0xf0) return [4, 0x90, 0xbf];
  if (b === 0xf4) return [4, 0x80, 0x8f];
  if (b >= 0xf1 && b <= 0xf3) return [4, 0x80, 0xbf];
  return [0, 0, 0];
}

/**
 * The rune at `i` of `bytes` as Go's utf8.DecodeRune reads it: [code point, width], or [-1, 1] for a byte that does
 * not start a valid sequence.
 */
export function runeAt(bytes, i) {
  const b = bytes[i];
  if (b < 0x80) return [b, 1];
  const [n, lo, hi] = leadOf(b);
  const second = bytes[i + 1];
  if (n === 0 || second === undefined || second < lo || second > hi) return [-1, 1];
  for (let k = 2; k < n; k++) if (!cont(bytes[i + k])) return [-1, 1];
  let cp = b & (0xff >> (n + 1));
  for (let k = 1; k < n; k++) cp = (cp << 6) | (bytes[i + k] & 63);
  return [cp, n];
}

/** The string Go's bytes read as: each byte of a bad sequence U+FFFD. */
export function fromBytes(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const [cp, width] = runeAt(bytes, i);
    out += String.fromCodePoint(cp < 0 ? 0xfffd : cp);
    i += width;
  }
  return out;
}
