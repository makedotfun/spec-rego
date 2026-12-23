// Shared block padding for L086-hashes (RFC 1321 section 3.1/3.2, FIPS 180-4 section 5.1.1): MD5, SHA-1 and
// SHA-256 all pad a message to a whole number of 64-byte blocks with a 1 bit, zero bits, and the message's bit
// length in the last eight bytes. They differ only in that length's byte order: MD5 writes it little-endian,
// SHA-1 and SHA-256 big-endian.

/**
 * `bytes` padded to a multiple of 64 bytes: a 0x80 byte, zero bytes up to eight bytes short of the end, then
 * the 64-bit bit length of `bytes`, little-endian when `littleEndian` and big-endian otherwise. A message
 * whose length is 56..63 mod 64 grows by a whole extra block, as the padding rule requires.
 */
export function padded(bytes, littleEndian) {
  const total = Math.ceil((bytes.length + 9) / 64) * 64;
  const out = new Uint8Array(total);
  out.set(bytes);
  out[bytes.length] = 0x80;
  // The bit length split in two 32-bit halves without losing precision on a long message:
  // low = (length mod 2^29) * 8, high = floor(length / 2^29).
  const low = (bytes.length % 0x20000000) * 8;
  const high = Math.floor(bytes.length / 0x20000000);
  const halves = littleEndian ? [low, high] : [high, low];
  for (let h = 0; h < 2; h++) {
    for (let i = 0; i < 4; i++) {
      const shift = littleEndian ? i * 8 : (3 - i) * 8;
      out[total - 8 + h * 4 + i] = Math.floor(halves[h] / 2 ** shift) % 256;
    }
  }
  return out;
}

/** The 32-bit word of the four bytes of `block` at `offset`, little-endian when `littleEndian`. */
export function wordAt(block, offset, littleEndian) {
  const b = [block[offset], block[offset + 1], block[offset + 2], block[offset + 3]];
  if (littleEndian) b.reverse();
  return (b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3];
}

/** `value` rotated left by `bits` within 32 bits, as a signed 32-bit integer. */
export function rotateLeft(value, bits) {
  return (value << bits) | (value >>> (32 - bits));
}

/** The digest bytes of the 32-bit `words`, each written little-endian when `littleEndian`, else big-endian. */
export function bytesOfWords(words, littleEndian) {
  const out = new Uint8Array(words.length * 4);
  words.forEach((word, w) => {
    for (let i = 0; i < 4; i++) {
      const shift = littleEndian ? i * 8 : (3 - i) * 8;
      out[w * 4 + i] = (word >>> shift) & 0xff;
    }
  });
  return out;
}
