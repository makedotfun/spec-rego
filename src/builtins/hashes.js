// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in
// DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/crypto.go) hashes the operand string's bytes with Go's crypto/md5,
// crypto/sha1 and crypto/sha256 and answers the digest in lowercase hex. The string's bytes are
// its UTF-8 encoding, a lone surrogate encoding as U+FFFD as Go's encoding of a replacement
// rune does. A non-string operand is the usual eval_type_error naming operand 1. The three
// digests are computed here from their specifications (RFC 1321, FIPS 180-4): 64-byte blocks,
// the 0x80-and-zeros padding with the message's bit length in the final eight bytes
// (little-endian for MD5, big-endian for the SHAs), all arithmetic modulo 2^32.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const HEX = '0123456789abcdef';

function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return Uint8Array.from(bytes);
}

// The message padded to a whole number of 64-byte blocks: a 0x80 byte, zeros, and the bit
// length in the last eight bytes, in the digest's byte order.
function padded(bytes, littleEndian) {
  const total = Math.ceil((bytes.length + 9) / 64) * 64;
  const out = new Uint8Array(total);
  out.set(bytes);
  out[bytes.length] = 0x80;
  let bits = BigInt(bytes.length) * 8n;
  for (let i = 0; i < 8; i += 1) {
    out[total - (littleEndian ? 8 - i : 1 + i)] = Number(bits & 0xffn);
    bits >>= 8n;
  }
  return out;
}

const rotl = (x, s) => ((x << s) | (x >>> (32 - s))) >>> 0;
const rotr = (x, s) => ((x >>> s) | (x << (32 - s))) >>> 0;
const wordLE = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const wordBE = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

function wordsToBytes(words, littleEndian) {
  const out = new Uint8Array(words.length * 4);
  words.forEach((w, i) => {
    for (let j = 0; j < 4; j += 1) out[i * 4 + j] = (w >>> (8 * (littleEndian ? j : 3 - j))) & 0xff;
  });
  return out;
}

// MD5's per-step constants: floor(abs(sin(i + 1)) * 2^32) for i in 0..63 (RFC 1321).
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
const MD5_S = [
  [7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21],
];

// One MD5 step's round function and message-word index, by step.
function md5Step(i, b, c, d) {
  if (i < 16) return { f: (b & c) | (~b & d), g: i };
  if (i < 32) return { f: (d & b) | (~d & c), g: (5 * i + 1) % 16 };
  if (i < 48) return { f: b ^ c ^ d, g: (3 * i + 5) % 16 };
  return { f: c ^ (b | ~d), g: (7 * i) % 16 };
}

function md5(bytes) {
  const msg = padded(bytes, true);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let block = 0; block < msg.length; block += 64) {
    const m = Array.from({ length: 16 }, (_, i) => wordLE(msg, block + 4 * i));
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i += 1) {
      const { f, g } = md5Step(i, b, c, d);
      const next = (b + rotl((a + f + MD5_K[i] + m[g]) >>> 0, MD5_S[i >> 4][i & 3])) >>> 0;
      [a, b, c, d] = [d, next, b, c];
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  return wordsToBytes([a0, b0, c0, d0], true);
}

function sha1(bytes) {
  const msg = padded(bytes, false);
  let h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let block = 0; block < msg.length; block += 64) {
    const w = new Array(80);
    for (let i = 0; i < 16; i += 1) w[i] = wordBE(msg, block + 4 * i);
    for (let i = 16; i < 80; i += 1) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i += 1) {
      let f;
      let k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const next = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      [a, b, c, d, e] = [next, a, rotl(b, 30), c, d];
    }
    h = h.map((v, i) => (v + [a, b, c, d, e][i]) >>> 0);
  }
  return wordsToBytes(h, false);
}

// SHA-256's round constants: the fractional parts of the cube roots of the first 64 primes,
// times 2^32; its initial state likewise from the square roots of the first 8 (FIPS 180-4).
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
  const msg = padded(bytes, false);
  let h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let block = 0; block < msg.length; block += 64) {
    const w = new Array(64);
    for (let i = 0; i < 16; i += 1) w[i] = wordBE(msg, block + 4 * i);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      [a, b, c, d, e, f, g, hh] = [(t1 + t2) >>> 0, a, b, c, (d + t1) >>> 0, e, f, g];
    }
    h = h.map((v, i) => (v + [a, b, c, d, e, f, g, hh][i]) >>> 0);
  }
  return wordsToBytes(h, false);
}

const DIGESTS = { md5, sha1, sha256 };

// digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` under 'md5', 'sha1' or
// 'sha256', for the leaves below (L087-hmac).
export function digest(algorithm, bytes) {
  if (!Object.hasOwn(DIGESTS, algorithm)) {
    throw new InternalError(`digest: unknown algorithm ${algorithm}`);
  }
  return DIGESTS[algorithm](Uint8Array.from(bytes));
}

function hexOf(bytes) {
  let out = '';
  for (const b of bytes) out += HEX[b >> 4] + HEX[b & 15];
  return out;
}

for (const algorithm of Object.keys(DIGESTS)) {
  const name = `crypto.${algorithm}`;
  defineBuiltin(name, {
    fn: (args) => hexOf(digest(algorithm, utf8Bytes(operandOf(name, 1, args[0], 'string')))),
  });
}
