// L086-hashes: the block plumbing MD5 (RFC 1321), SHA-1 and SHA-256 (FIPS 180-4) share. All three pad a
// message the same way -- a 0x80 byte, zeros, then the message's bit length in the last eight bytes of a
// 64-byte block -- and differ only in the length's byte order (MD5 little-endian, the SHAs big-endian) and
// in the byte order of the message words. Words are held as signed 32-bit integers, JavaScript's bitwise
// values; addition wraps with `| 0`, which is addition modulo 2^32.

/** `x` rotated left by `n` bits (1 <= n < 32). */
export const rotateLeft = (x, n) => (x << n) | (x >>> (32 - n));

/** `x` rotated right by `n` bits (1 <= n < 32). */
export const rotateRight = (x, n) => (x >>> n) | (x << (32 - n));

/** Writes the 32-bit `value` into `out` at `offset`, little-endian when `little`, else big-endian. */
function putWord(out, offset, value, little) {
  for (let i = 0; i < 4; i += 1) {
    out[offset + (little ? i : 3 - i)] = (value >>> (8 * i)) & 0xff;
  }
}

/**
 * `bytes` padded to a whole number of 64-byte blocks: the bytes, a 0x80, zeros, and the 64-bit bit length
 * last -- low word first and each word little-endian for MD5, high word first and big-endian for SHA-1/256.
 * The length is exact while the message is under 2^50 bytes, far past any string this program holds.
 */
export function padded(bytes, little) {
  const total = Math.ceil((bytes.length + 9) / 64) * 64;
  const out = new Uint8Array(total);
  out.set(bytes);
  out[bytes.length] = 0x80;
  const low = (bytes.length * 8) % 4294967296;
  const high = Math.floor(bytes.length / 536870912);
  putWord(out, total - 8, little ? low : high, little);
  putWord(out, total - 4, little ? high : low, little);
  return out;
}

/** The sixteen 32-bit words of the block of `bytes` at `offset`, in the given byte order. */
export function blockWords(bytes, offset, little) {
  const words = new Uint32Array(16);
  for (let i = 0; i < 16; i += 1) {
    const j = offset + 4 * i;
    words[i] = little
      ? bytes[j] | (bytes[j + 1] << 8) | (bytes[j + 2] << 16) | (bytes[j + 3] << 24)
      : (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
  }
  return words;
}

/** The digest bytes of the state `words`, each word in the given byte order. */
export function bytesOfWords(words, little) {
  const out = new Uint8Array(words.length * 4);
  words.forEach((word, i) => putWord(out, 4 * i, word, little));
  return out;
}
