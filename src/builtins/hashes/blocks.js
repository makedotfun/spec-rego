// L086-hashes helpers: the 64-byte block padding MD5, SHA-1 and SHA-256 share (a 0x80 byte, zeros, then the
// message's bit length as a 64-bit word: little-endian for MD5, big-endian for the SHA family), reading and
// writing 32-bit words in either byte order, and 32-bit rotations. Words are signed 32-bit values throughout
// (JavaScript's bitwise operators' own form); a sum of a few of them is exact in a double, so `| 0` after an
// addition is addition modulo 2^32.

/** `bytes` padded to a whole number of 64-byte blocks, the bit length written little- or big-endian. */
export function padded(bytes, little) {
  const length = bytes.length;
  const total = length + 9 + ((64 - ((length + 9) % 64)) % 64);
  const out = new Uint8Array(total);
  out.set(bytes);
  out[length] = 0x80;
  // The bit length modulo 2^64, split without ever forming it: the low word is the low 29 bytes' worth of
  // bits, the high word the rest, so a message past 512 MiB still pads as Go's hashes pad it.
  const low = (length % 0x20000000) * 8;
  const high = Math.floor(length / 0x20000000);
  writeWord(out, total - 8, little ? low : high, little);
  writeWord(out, total - 4, little ? high : low, little);
  return out;
}

/** The 32-bit word at `offset` in `block`, read little- or big-endian. */
export function wordAt(block, offset, little) {
  const b0 = block[offset];
  const b1 = block[offset + 1];
  const b2 = block[offset + 2];
  const b3 = block[offset + 3];
  return little ? b0 | (b1 << 8) | (b2 << 16) | (b3 << 24) : (b0 << 24) | (b1 << 16) | (b2 << 8) | b3;
}

/** `word` written into `out` at `offset`, little- or big-endian. */
export function writeWord(out, offset, word, little) {
  for (let i = 0; i < 4; i++) out[offset + (little ? i : 3 - i)] = (word >>> (8 * i)) & 0xff;
}

/** The digest bytes of the state `words`, each written little- or big-endian. */
export function bytesOf(words, little) {
  const out = new Uint8Array(words.length * 4);
  words.forEach((word, i) => writeWord(out, i * 4, word, little));
  return out;
}

/** `x` rotated left by `n` bits (1..31), as a signed 32-bit value. */
export function rotl(x, n) {
  return (x << n) | (x >>> (32 - n));
}

/** `x` rotated right by `n` bits (1..31), as a signed 32-bit value. */
export function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}
