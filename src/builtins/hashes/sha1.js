// L086-hashes: SHA-1 (FIPS 180-4) over bytes, big-endian words, 80 rounds.
import { addState, bigEndianWords, padMessage, rotl32, wordsToBytes } from './bytes.js';

function block(state, bytes, off) {
  const w = bigEndianWords(bytes, off, 16);
  for (let i = 16; i < 80; i += 1) w.push(rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1));
  let [a, b, c, d, e] = state;
  for (let i = 0; i < 80; i += 1) {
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
    const temp = (rotl32(a, 5) + f + e + k + w[i]) >>> 0;
    e = d;
    d = c;
    c = rotl32(b, 30);
    b = a;
    a = temp;
  }
  addState(state, [a, b, c, d, e]);
}

/** SHA-1 of `bytes` as a 20-byte Uint8Array. */
export function sha1(bytes) {
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const data = padMessage(bytes, true);
  for (let off = 0; off < data.length; off += 64) block(state, data, off);
  return wordsToBytes(state, true);
}
