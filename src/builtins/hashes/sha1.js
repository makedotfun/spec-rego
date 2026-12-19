// L086-hashes: SHA-1 (FIPS 180-1) in plain JavaScript. All arithmetic is modulo 2^32: sums stay exact in a
// double and `| 0` wraps them, rotations use the unsigned shift.

import { blockWords, padMessage, stateBytes } from './pad.js';

const rotl = (x, s) => (x << s) | (x >>> (32 - s));

// One round's mixing function and constant, by band of twenty.
function mix(round, b, c, d) {
  if (round < 20) return (b & c) | (~b & d);
  if (round < 40) return b ^ c ^ d;
  if (round < 60) return (b & c) | (b & d) | (c & d);
  return b ^ c ^ d;
}

function constant(round) {
  if (round < 20) return 0x5a827999;
  if (round < 40) return 0x6ed9eba1;
  if (round < 60) return 0x8f1bbcdc;
  return 0xca62c1d6;
}

function block(state, words) {
  const w = words.slice();
  for (let i = 16; i < 80; i += 1) {
    w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
  }
  let [a, b, c, d, e] = state;
  for (let i = 0; i < 80; i += 1) {
    const next = (rotl(a, 5) + mix(i, b, c, d) + e + constant(i) + w[i]) | 0;
    e = d;
    d = c;
    c = rotl(b, 30);
    b = a;
    a = next;
  }
  return state.map((word, i) => (word + [a, b, c, d, e][i]) | 0);
}

/** The 20-byte SHA-1 digest of `bytes` (a Uint8Array). */
export function sha1(bytes) {
  const padded = padMessage(bytes, false);
  let state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let offset = 0; offset < padded.length; offset += 64) {
    state = block(state, blockWords(padded, offset, false));
  }
  return stateBytes(state, false);
}
