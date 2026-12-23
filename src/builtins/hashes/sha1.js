// SHA-1 (FIPS 180-4 section 6.1), written from the specification for L086-hashes. The message is padded
// big-endian (blocks.js), each 64-byte block expands to eighty big-endian words, and eighty steps in four
// bands of twenty mix them into the five-word state. All arithmetic is modulo 2^32, which JavaScript's
// signed 32-bit bitwise operators and exact double sums give directly.

import { bytesOfWords, padded, rotateLeft, wordAt } from './blocks.js';

/** The band function and constant of step `i` (0..79) over the state words `b`, `c`, `d` (FIPS 180-4 4.1.1). */
function stepMix(i, b, c, d) {
  if (i < 20) return [(b & c) | (~b & d), 0x5a827999];
  if (i < 40) return [b ^ c ^ d, 0x6ed9eba1];
  if (i < 60) return [(b & c) | (b & d) | (c & d), 0x8f1bbcdc];
  return [b ^ c ^ d, 0xca62c1d6];
}

/** The eighty schedule words of the block of `message` at `block` (FIPS 180-4 6.1.2, step 1). */
function schedule(message, block) {
  const w = Array.from({ length: 16 }, (_, i) => wordAt(message, block + i * 4, false));
  for (let i = 16; i < 80; i++) w.push(rotateLeft(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1));
  return w;
}

/** The 20-byte SHA-1 digest of `bytes` (a Uint8Array). */
export function sha1Digest(bytes) {
  const message = padded(bytes, false);
  // The initial hash value of FIPS 180-4 section 5.3.1, as signed 32-bit words.
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0].map((w) => w | 0);
  for (let block = 0; block < message.length; block += 64) {
    const w = schedule(message, block);
    let [a, b, c, d, e] = state;
    for (let i = 0; i < 80; i++) {
      const [mix, k] = stepMix(i, b, c, d);
      const temp = (rotateLeft(a, 5) + mix + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = rotateLeft(b, 30);
      b = a;
      a = temp;
    }
    [a, b, c, d, e].forEach((word, i) => {
      state[i] = (state[i] + word) | 0;
    });
  }
  return bytesOfWords(state, false);
}
