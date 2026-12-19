// L086-hashes shared padding: the Merkle-Damgard padding md5, sha1 and sha256 all use. Append a 0x80 byte,
// then zero bytes until the length is 56 mod 64, then the original bit length as a 64-bit integer, little-endian
// for md5 and big-endian for sha1 and sha256. The bit length is written from the byte length with doubles, exact
// for any input a JavaScript string or Uint8Array can hold here (well under 2^50 bytes).

export function padMessage(bytes, littleEndian) {
  const len = bytes.length;
  const total = len + 9 + ((55 - (len % 64) + 64) % 64);
  const out = new Uint8Array(total);
  out.set(bytes);
  out[len] = 0x80;
  let bits = len * 8;
  for (let i = 0; i < 8; i += 1) {
    const byte = bits % 256;
    out[littleEndian ? total - 8 + i : total - 1 - i] = byte;
    bits = (bits - byte) / 256;
  }
  return out;
}

// The 32-bit words of one 64-byte block of `padded` at `offset`, in the algorithm's byte order.
export function blockWords(padded, offset, littleEndian) {
  const words = new Array(16);
  for (let i = 0; i < 16; i += 1) {
    const j = offset + i * 4;
    words[i] = littleEndian
      ? padded[j] | (padded[j + 1] << 8) | (padded[j + 2] << 16) | (padded[j + 3] << 24)
      : (padded[j] << 24) | (padded[j + 1] << 16) | (padded[j + 2] << 8) | padded[j + 3];
  }
  return words;
}

// The state words written out as bytes, in the algorithm's byte order.
export function stateBytes(state, littleEndian) {
  const out = new Uint8Array(state.length * 4);
  state.forEach((word, i) => {
    for (let k = 0; k < 4; k += 1) {
      out[i * 4 + (littleEndian ? k : 3 - k)] = (word >>> (k * 8)) & 0xff;
    }
  });
  return out;
}
