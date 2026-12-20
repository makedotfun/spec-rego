// L086-hashes helpers: the 32-bit word arithmetic and Merkle-Damgard padding MD5, SHA-1 and SHA-256 share.
// Words are held as signed 32-bit integers (JavaScript's bitwise operators' own form); every addition is
// reduced modulo 2^32 with `| 0`, which is exact because a sum of a few words stays far inside the double
// range. Padding appends a 0x80 byte, zeros, and the message's bit length as a 64-bit integer, little-endian
// for MD5 and big-endian for the SHA family, to a whole number of 64-byte blocks.

/** `x` rotated left by `n` bits (1..31), as a signed 32-bit word. */
export const rotl = (x, n) => (x << n) | (x >>> (32 - n));

/** `x` rotated right by `n` bits (1..31), as a signed 32-bit word. */
export const rotr = (x, n) => (x >>> n) | (x << (32 - n));

/** The sum of `words` modulo 2^32, as a signed 32-bit word. */
export function add(...words) {
  let sum = 0;
  for (const word of words) sum = (sum + word) | 0;
  return sum;
}

/** `bytes` padded to a multiple of 64 bytes; the 64-bit bit length is little-endian when `little`. */
export function padded(bytes, little) {
  const length = bytes.length;
  const total = length + 9 + ((64 - ((length + 9) % 64)) % 64);
  const out = new Uint8Array(total);
  out.set(bytes);
  out[length] = 0x80;
  let bits = BigInt(length) * 8n;
  for (let i = 0; i < 8; i += 1) {
    out[total - 8 + (little ? i : 7 - i)] = Number(bits & 0xffn);
    bits >>= 8n;
  }
  return out;
}

/** The sixteen 32-bit words of the 64-byte block of `data` at `offset`, little-endian when `little`. */
export function blockWords(data, offset, little) {
  const words = new Array(16);
  for (let i = 0; i < 16; i += 1) {
    const at = offset + i * 4;
    words[i] = little
      ? data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)
      : (data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3];
  }
  return words;
}

/** The bytes of `words`, each little-endian when `little`, big-endian otherwise. */
export function wordsBytes(words, little) {
  const out = new Uint8Array(words.length * 4);
  words.forEach((word, i) => {
    for (let j = 0; j < 4; j += 1) {
      out[i * 4 + (little ? j : 3 - j)] = (word >>> (j * 8)) & 0xff;
    }
  });
  return out;
}
