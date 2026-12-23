// SHA-1 (FIPS 180-1) over a byte array, returning the 20 digest bytes.

import { pad, rotl, stateBytes, wordsBE } from './common.js';

function roundFn(i, b, c, d) {
  if (i < 20) return (b & c) | (~b & d);
  if (i < 40) return b ^ c ^ d;
  if (i < 60) return (b & c) | (b & d) | (c & d);
  return b ^ c ^ d;
}

const roundK = (i) => (i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6);

export function sha1(bytes) {
  const msg = pad(bytes, false);
  let h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let off = 0; off < msg.length; off += 64) {
    const w = new Int32Array(80);
    w.set(wordsBE(msg, off));
    for (let i = 16; i < 80; i += 1) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i += 1) {
      const tmp = (rotl(a, 5) + roundFn(i, b, c, d) + e + roundK(i) + w[i]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = tmp;
    }
    h = h.map((v, i) => (v + [a, b, c, d, e][i]) | 0);
  }
  return stateBytes(h, false);
}
