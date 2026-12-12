// L086-hashes: MD5 (RFC 1321) in plain JavaScript. The K table is computed at load from the sine formula, so no
// constant table is written out: K[i] = floor(abs(sin(i + 1)) * 2^32).

import { addState, loadWords, rotl, runDigest } from './common.js';

/** The per-round shift amounts, four rounds of sixteen steps. */
const S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

/** K[i] = floor(abs(sin(i + 1)) * 2^32), the sine table of RFC 1321. */
const K = [];
for (let i = 0; i < 64; i++) K.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296));

/** One 64-step compression of the block at `off` of `buf` into `state` (four words, mutated in place). */
function processBlock(state, buf, off) {
  const m = loadWords(buf, off, false);
  let [a, b, c, d] = state;
  for (let i = 0; i < 64; i++) {
    let f;
    let g;
    if (i < 16) {
      f = (b & c) | (~b & d);
      g = i;
    } else if (i < 32) {
      f = (d & b) | (~d & c);
      g = (5 * i + 1) % 16;
    } else if (i < 48) {
      f = b ^ c ^ d;
      g = (3 * i + 5) % 16;
    } else {
      f = c ^ (b | ~d);
      g = (7 * i) % 16;
    }
    const tmp = d;
    d = c;
    c = b;
    b = (b + rotl((a + f + K[i] + m[g]) | 0, S[i])) | 0;
    a = tmp;
  }
  addState(state, [a, b, c, d]);
}

/** The MD5 digest of `bytes`, as 16 bytes. */
export function md5(bytes) {
  return runDigest(bytes, false, [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476], processBlock);
}
