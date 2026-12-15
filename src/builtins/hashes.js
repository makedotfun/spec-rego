// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/crypto.go hashes the operand string's bytes (Go strings are UTF-8) and answers the digest in
// lowercase hex; a non-string operand is an eval_type_error in OPA's words. The algorithms are RFC 1321 (MD5)
// and FIPS 180-4 (SHA-1, SHA-256), written out over 32-bit words: every addition is taken modulo 2^32 with
// `| 0` (a sum of a few words is exact in a double, so the truncation is the modulo), and rotations are
// `(x << n) | (x >>> (32 - n))`. Padding is Merkle-Damgard: a 0x80 byte, zeros up to 56 bytes in the last
// 64-byte block, then the message length in bits as a 64-bit integer, little-endian for MD5 and big-endian
// for the SHAs. `digest(algorithm, bytes)` is the shared export L087-hmac builds on: raw bytes in, the raw
// digest bytes out, the input never changed.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const rotl = (x, n) => (x << n) | (x >>> (32 - n));
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

// The UTF-8 bytes of a Rego string. Values are well-formed (DESIGN.md "Values": a lone surrogate escape reads
// as U+FFFD), so the surrogate arm is only belt and braces, and answers U+FFFD's bytes as Go's range would.
function utf8(text) {
  const bytes = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return Uint8Array.from(bytes);
}

// `bytes` padded to a whole number of 64-byte blocks, the bit length last, in the algorithm's byte order.
function padded(bytes, little) {
  const total = Math.ceil((bytes.length + 9) / 64) * 64;
  const out = new Uint8Array(total);
  out.set(bytes);
  out[bytes.length] = 0x80;
  const low = (bytes.length & 0x1fffffff) * 8;
  const high = Math.floor(bytes.length / 0x20000000);
  for (let i = 0; i < 8; i++) {
    const word = (i < 4) === little ? low : high;
    const shift = little ? (i % 4) * 8 : (3 - (i % 4)) * 8;
    out[total - 8 + i] = (word >>> shift) & 0xff;
  }
  return out;
}

// The sixteen 32-bit words of the block at `offset`, in the algorithm's byte order.
function words(block, offset, little) {
  const w = new Array(16);
  for (let i = 0; i < 16; i++) {
    const j = offset + i * 4;
    w[i] = little
      ? block[j] | (block[j + 1] << 8) | (block[j + 2] << 16) | (block[j + 3] << 24)
      : (block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3];
  }
  return w;
}

// The state words as bytes, in the algorithm's byte order.
function bytesOf(state, little) {
  const out = new Uint8Array(state.length * 4);
  state.forEach((word, i) => {
    for (let j = 0; j < 4; j++) out[i * 4 + j] = (word >>> (little ? j * 8 : (3 - j) * 8)) & 0xff;
  });
  return out;
}

// MD5's per-step constants: floor(abs(sin(i + 1)) * 2^32) for i in 0..63 (RFC 1321), and its rotation amounts,
// four to a round.
const MD5_K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];
const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

// One MD5 step's round function value and message-word index, by round (0..3).
function md5Round(round, i, b, c, d) {
  if (round === 0) return [(b & c) | (~b & d), i];
  if (round === 1) return [(d & b) | (~d & c), (5 * i + 1) % 16];
  if (round === 2) return [b ^ c ^ d, (3 * i + 5) % 16];
  return [c ^ (b | ~d), (7 * i) % 16];
}

function md5(bytes) {
  const block = padded(bytes, true);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let offset = 0; offset < block.length; offset += 64) {
    const m = words(block, offset, true);
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const [f, g] = md5Round(i >> 4, i, b, c, d);
      const sum = (a + f + MD5_K[i] + m[g]) | 0;
      [a, b, c, d] = [d, (b + rotl(sum, MD5_S[((i >> 4) << 2) | (i & 3)])) | 0, b, c];
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }
  return bytesOf([a0, b0, c0, d0], true);
}

// One SHA-1 step's round function value and constant, by step.
function sha1Round(i, b, c, d) {
  if (i < 20) return [(b & c) | (~b & d), 0x5a827999];
  if (i < 40) return [b ^ c ^ d, 0x6ed9eba1];
  if (i < 60) return [(b & c) | (b & d) | (c & d), 0x8f1bbcdc];
  return [b ^ c ^ d, 0xca62c1d6];
}

function sha1(bytes) {
  const block = padded(bytes, false);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let offset = 0; offset < block.length; offset += 64) {
    const w = words(block, offset, false);
    for (let i = 16; i < 80; i++) w.push(rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1));
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      const [f, k] = sha1Round(i, b, c, d);
      [a, b, c, d, e] = [(rotl(a, 5) + f + e + k + w[i]) | 0, a, rotl(b, 30), c, d];
    }
    for (let i = 0; i < 5; i++) h[i] = (h[i] + [a, b, c, d, e][i]) | 0;
  }
  return bytesOf(h, false);
}

// SHA-256's round constants: the fractional parts of the cube roots of the first 64 primes (FIPS 180-4).
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256(bytes) {
  const block = padded(bytes, false);
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let offset = 0; offset < block.length; offset += 64) {
    const w = words(block, offset, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w.push((w[i - 16] + s0 + w[i - 7] + s1) | 0);
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const bigS1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + bigS1 + ch + SHA256_K[i] + w[i]) | 0;
      const bigS0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      [a, b, c, d, e, f, g, hh] = [(t1 + bigS0 + maj) | 0, a, b, c, (d + t1) | 0, e, f, g];
    }
    const v = [a, b, c, d, e, f, g, hh];
    for (let i = 0; i < 8; i++) h[i] = (h[i] + v[i]) | 0;
  }
  return bytesOf(h, false);
}

const ALGORITHMS = { md5, sha1, sha256 };

/** digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` under md5, sha1 or sha256. */
export function digest(algorithm, bytes) {
  if (!Object.hasOwn(ALGORITHMS, algorithm)) throw new Error(`digest: unknown algorithm ${algorithm}`);
  const fn = ALGORITHMS[algorithm];
  return fn(bytes);
}

const hexOf = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const hashBuiltin = (algorithm) => ([value], { name }) =>
  hexOf(digest(algorithm, utf8(operandOf(name, 1, value, 'string'))));

defineBuiltin('crypto.md5', { fn: hashBuiltin('md5') });
defineBuiltin('crypto.sha1', { fn: hashBuiltin('sha1') });
defineBuiltin('crypto.sha256', { fn: hashBuiltin('sha256') });
