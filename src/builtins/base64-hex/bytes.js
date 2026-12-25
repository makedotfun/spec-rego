// Strings as Go holds them, UTF-8 bytes: a string's bytes, and bytes read back as a string the way Go's encoders write
// them out (each byte that does not start a valid UTF-8 sequence is one U+FFFD).

/** The UTF-8 bytes of the well-formed string `s`. */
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

// The code point and length of the UTF-8 sequence at `i` (Go's utf8.DecodeRune), or null when it is not valid.
function decodeAt(bytes, i) {
  const b = bytes[i];
  if (b < 0x80) return [b, 1];
  const len = b >= 0xf0 && b <= 0xf4 ? 4 : b >= 0xe0 ? 3 : b >= 0xc2 && b < 0xe0 ? 2 : 0;
  if (len === 0 || b > 0xf4) return null;
  let cp = b & (0xff >> (len + 1));
  for (let j = 1; j < len; j++) {
    if (!cont(bytes[i + j])) return null;
    cp = (cp << 6) | (bytes[i + j] & 63);
  }
  const min = [0, 0, 0x80, 0x800, 0x10000][len];
  if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
  return [cp, len];
}

/** The string of `bytes`, each byte that starts no valid UTF-8 sequence read as U+FFFD. */
export function fromBytes(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const r = decodeAt(bytes, i);
    out += r === null ? '�' : String.fromCodePoint(r[0]);
    i += r === null ? 1 : r[1];
  }
  return out;
}
