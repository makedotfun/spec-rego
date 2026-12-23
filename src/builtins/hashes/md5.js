// MD5 (RFC 1321), written from the specification for L086-hashes. The message is padded little-endian
// (blocks.js), each 64-byte block is read as sixteen little-endian words, and four rounds of sixteen steps
// mix them into the four-word state. All arithmetic is modulo 2^32: JavaScript's bitwise operators already
// work on signed 32-bit integers, and a sum of a few such words is exact in a double before the rotation
// truncates it back to 32 bits.

import { bytesOfWords, padded, rotateLeft, wordAt } from './blocks.js';

// The per-step left rotations of RFC 1321 section 3.4, one row of four per round, each row used four times.
const SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

// The constants K[i] = floor(abs(sin(i + 1)) * 2^32) of RFC 1321 section 3.4, tabulated in the RFC.
const K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

/** The auxiliary function and message-word index of step `i` (0..63) over the state words `b`, `c`, `d`. */
function stepMix(i, b, c, d) {
  if (i < 16) return [(b & c) | (~b & d), i];
  if (i < 32) return [(d & b) | (~d & c), (5 * i + 1) % 16];
  if (i < 48) return [b ^ c ^ d, (3 * i + 5) % 16];
  return [c ^ (b | ~d), (7 * i) % 16];
}

/** The 16-byte MD5 digest of `bytes` (a Uint8Array). */
export function md5Digest(bytes) {
  const message = padded(bytes, true);
  // The initial state of RFC 1321 section 3.3, as signed 32-bit words.
  let [a, b, c, d] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476].map((w) => w | 0);
  for (let block = 0; block < message.length; block += 64) {
    const words = Array.from({ length: 16 }, (_, i) => wordAt(message, block + i * 4, true));
    const saved = [a, b, c, d];
    for (let i = 0; i < 64; i++) {
      const [mix, g] = stepMix(i, b, c, d);
      const sum = a + mix + K[i] + words[g];
      a = d;
      d = c;
      c = b;
      b = (b + rotateLeft(sum, SHIFTS[i])) | 0;
    }
    a = (a + saved[0]) | 0;
    b = (b + saved[1]) | 0;
    c = (c + saved[2]) | 0;
    d = (d + saved[3]) | 0;
  }
  return bytesOfWords([a, b, c, d], true);
}
