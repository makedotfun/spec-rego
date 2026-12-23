// L086-hashes: SHA-1 (FIPS 180-4) over a Uint8Array, in plain JavaScript. Big-endian throughout: the
// message words, the padded bit length, and the five state words of the digest.

import { blockWords, bytesOfWords, padded, rotateLeft } from './common.js';

/** The round function and constant for step `i` over the state words b, c, d. */
function round(i, b, c, d) {
  if (i < 20) return [(b & c) | (~b & d), 0x5a827999];
  if (i < 40) return [b ^ c ^ d, 0x6ed9eba1];
  if (i < 60) return [(b & c) | (b & d) | (c & d), 0x8f1bbcdc];
  return [b ^ c ^ d, 0xca62c1d6];
}

/** The eighty schedule words of one block: its sixteen words, then each the rotation of four earlier. */
function schedule(message, offset) {
  const words = new Uint32Array(80);
  words.set(blockWords(message, offset, false));
  for (let i = 16; i < 80; i += 1) {
    words[i] = rotateLeft(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1);
  }
  return words;
}

/** The SHA-1 digest of `bytes`, twenty bytes. */
export function sha1(bytes) {
  const message = padded(bytes, false);
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let offset = 0; offset < message.length; offset += 64) {
    const words = schedule(message, offset);
    let [a, b, c, d, e] = state;
    for (let i = 0; i < 80; i += 1) {
      const [f, k] = round(i, b, c, d);
      const temp = (rotateLeft(a, 5) + f + e + k + words[i]) | 0;
      e = d;
      d = c;
      c = rotateLeft(b, 30);
      b = a;
      a = temp;
    }
    const worked = [a, b, c, d, e];
    for (let i = 0; i < 5; i += 1) state[i] = (state[i] + worked[i]) | 0;
  }
  return bytesOfWords(state, false);
}
