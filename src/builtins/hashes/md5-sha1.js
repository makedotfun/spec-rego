// L086-hashes: MD5 (RFC 1321) and SHA-1 (FIPS 180-4) over an array of bytes, in plain JavaScript.

import { bytes32, padded, rotl, words32 } from './words.js';

const MD5_K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501, 0x698098d8, 0x8b44f7af,
  0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa,
  0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8, 0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8,
  0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665, 0xf4292244, 0x432aff97,
  0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1, 0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
  0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];
const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

// One MD5 step's mixing function and message word index.
function md5Round(i, b, c, d) {
  if (i < 16) return [(b & c) | (~b & d), i];
  if (i < 32) return [(d & b) | (~d & c), (5 * i + 1) % 16];
  if (i < 48) return [b ^ c ^ d, (3 * i + 5) % 16];
  return [c ^ (b | ~d), (7 * i) % 16];
}

export function md5(bytes) {
  const w = words32(padded(bytes, 64, 8, true), true);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let off = 0; off < w.length; off += 16) {
    let [a, b, c, d] = h;
    for (let i = 0; i < 64; i += 1) {
      const [f, g] = md5Round(i, b, c, d);
      const sum = (a + f + MD5_K[i] + w[off + g]) >>> 0;
      [a, b, c, d] = [d, (b + rotl(sum, MD5_S[(i >> 4) * 4 + (i % 4)])) >>> 0, b, c];
    }
    [a, b, c, d].forEach((x, i) => { h[i] = (h[i] + x) >>> 0; });
  }
  return bytes32(h, true);
}

// One SHA-1 step's function and constant.
function sha1Round(t, b, c, d) {
  if (t < 20) return [(b & c) | (~b & d), 0x5a827999];
  if (t < 40) return [b ^ c ^ d, 0x6ed9eba1];
  if (t < 60) return [(b & c) | (b & d) | (c & d), 0x8f1bbcdc];
  return [b ^ c ^ d, 0xca62c1d6];
}

export function sha1(bytes) {
  const w = words32(padded(bytes, 64, 8, false), false);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let off = 0; off < w.length; off += 16) {
    const s = w.slice(off, off + 16);
    for (let t = 16; t < 80; t += 1) s.push(rotl(s[t - 3] ^ s[t - 8] ^ s[t - 14] ^ s[t - 16], 1));
    let [a, b, c, d, e] = h;
    for (let t = 0; t < 80; t += 1) {
      const [f, k] = sha1Round(t, b, c, d);
      [a, b, c, d, e] = [(rotl(a, 5) + f + e + k + s[t]) >>> 0, a, rotl(b, 30), c, d];
    }
    [a, b, c, d, e].forEach((x, i) => { h[i] = (h[i] + x) >>> 0; });
  }
  return bytes32(h, false);
}
