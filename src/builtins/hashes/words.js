// L086-hashes: the message padding and word packing the Merkle-Damgard hashes share (RFC 1321, FIPS 180-4).

/** `bytes` padded: a 0x80 byte, zeros, then the bit length in `lengthBytes` bytes, to a multiple of `block` bytes. */
export function padded(bytes, block, lengthBytes, littleEndian) {
  const out = [...bytes, 0x80];
  while ((out.length + lengthBytes) % block !== 0) out.push(0);
  let bits = BigInt(bytes.length) * 8n;
  const length = [];
  for (let i = 0; i < lengthBytes; i += 1) {
    length.push(Number(bits & 0xffn));
    bits >>= 8n;
  }
  return [...out, ...(littleEndian ? length : length.reverse())];
}

/** The 32-bit words of `bytes` (a multiple of 4 long), big-endian or little-endian. */
export function words32(bytes, littleEndian) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 4) {
    const [a, b, c, d] = littleEndian ? [bytes[i + 3], bytes[i + 2], bytes[i + 1], bytes[i]] : bytes.slice(i, i + 4);
    out.push(((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
  }
  return out;
}

/** The bytes of the 32-bit `words`, big-endian or little-endian. */
export function bytes32(words, littleEndian) {
  return words.flatMap((w) => {
    const be = [(w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255];
    return littleEndian ? be.reverse() : be;
  });
}

export const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
export const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
