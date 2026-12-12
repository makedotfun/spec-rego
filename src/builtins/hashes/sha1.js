// L086-hashes: SHA-1 (FIPS 180-1) in plain JavaScript. No constant table is needed: the four round constants are
// single words, and the message schedule is extended from the block itself.

import { addState, loadWords, rotl, runDigest } from './common.js';

/** One 80-step compression of the block at `off` of `buf` into `state` (five words, mutated in place). */
function processBlock(state, buf, off) {
  const w = loadWords(buf, off, true);
  for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
  let [a, b, c, d, e] = state;
  for (let i = 0; i < 80; i++) {
    let f;
    let k;
    if (i < 20) {
      f = (b & c) | (~b & d);
      k = 0x5a827999;
    } else if (i < 40) {
      f = b ^ c ^ d;
      k = 0x6ed9eba1;
    } else if (i < 60) {
      f = (b & c) | (b & d) | (c & d);
      k = 0x8f1bbcdc;
    } else {
      f = b ^ c ^ d;
      k = 0xca62c1d6;
    }
    const tmp = (rotl(a, 5) + f + e + k + w[i]) | 0;
    e = d;
    d = c;
    c = rotl(b, 30);
    b = a;
    a = tmp;
  }
  addState(state, [a, b, c, d, e]);
}

/** The SHA-1 digest of `bytes`, as 20 bytes. */
export function sha1(bytes) {
  return runDigest(bytes, true, [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0], processBlock);
}
