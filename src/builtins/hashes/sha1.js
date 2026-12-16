// L086-hashes: SHA-1 (FIPS 180-1) over a Uint8Array, in plain JavaScript. Words are read and the digest
// written big-endian; the message schedule expands each block's 16 words to 80.

import { bytesOf, padded, rotl, wordAt } from './blocks.js';

const K = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc | 0, 0xca62c1d6 | 0];

// One step's round function, by round: choose, parity, majority, parity.
function roundOf(i, b, c, d) {
  if (i < 20) return (b & c) | (~b & d);
  if (i < 40) return b ^ c ^ d;
  if (i < 60) return (b & c) | (b & d) | (c & d);
  return b ^ c ^ d;
}

/** The 20-byte SHA-1 digest of `bytes` (a Uint8Array). */
export function sha1Digest(bytes) {
  const block = padded(bytes, false);
  const state = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476, 0xc3d2e1f0 | 0];
  const w = new Array(80);
  for (let at = 0; at < block.length; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = wordAt(block, at + 4 * i, false);
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = state;
    for (let i = 0; i < 80; i++) {
      const sum = (rotl(a, 5) + roundOf(i, b, c, d) + e + K[(i / 20) | 0] + w[i]) | 0;
      [a, b, c, d, e] = [sum, a, rotl(b, 30), c, d];
    }
    for (let i = 0; i < 5; i++) state[i] = (state[i] + [a, b, c, d, e][i]) | 0;
  }
  return bytesOf(state, false);
}
