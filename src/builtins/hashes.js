// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's three hash builtins (topdown/builtins.go: builtinCryptoMD5, builtinCryptoSHA1, builtinCryptoSHA256)
// each take one string and answer the lowercase hex of its digest: Go hashes the string's bytes, which are its
// UTF-8 encoding, so a string here is encoded code point by code point (astral runes included) before hashing.
// Another operand type is the operand type error core/operands.js builds in OPA's words
// (`crypto.md5: operand 1 must be string but got number`); whether it stops the query is the evaluator's
// business (DESIGN.md "Builtin errors").
//
// The three digests are the standard Merkle-Damgard constructions over 64-byte blocks, written out here because
// the ready-made platform hashes are banned (DESIGN.md "What a pull request must meet"): MD5 (RFC 1321) reads
// its words and its length little-endian, SHA-1 and SHA-256 (FIPS 180-4) big-endian. All arithmetic is on
// 32-bit words: a sum of a few words is exact in a double, and `| 0` folds it back to a signed word.
//
// digest(algorithm, bytes) is exported for L087-hmac, which hashes byte strings it builds itself.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

/** The UTF-8 bytes of a well-formed string, code point by code point. */
function utf8Bytes(text) {
  const bytes = [];
  for (const rune of text) {
    const cp = rune.codePointAt(0);
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return Uint8Array.from(bytes);
}

/**
 * `bytes` padded to whole 64-byte blocks: a 0x80 byte, zeros, then the message length in bits as a 64-bit
 * integer in the digest's byte order. The length splits into low and high words so no word ever leaves the
 * exact-integer range of a double.
 */
function padded(bytes, littleEndian) {
  const total = Math.ceil((bytes.length + 9) / 64) * 64;
  const out = new Uint8Array(total);
  out.set(bytes);
  out[bytes.length] = 0x80;
  const bitLength = bytes.length * 8;
  const low = bitLength % 0x100000000;
  const high = Math.floor(bitLength / 0x100000000);
  for (let i = 0; i < 4; i++) {
    const lo = (low >>> (8 * i)) & 0xff;
    const hi = (high >>> (8 * i)) & 0xff;
    if (littleEndian) {
      out[total - 8 + i] = lo;
      out[total - 4 + i] = hi;
    } else {
      out[total - 8 + (3 - i)] = hi;
      out[total - 4 + (3 - i)] = lo;
    }
  }
  return out;
}

const wordLE = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
const wordBE = (b, o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
const rotl = (x, n) => (x << n) | (x >>> (32 - n));
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

/** The digest bytes of 32-bit `words`, each word in the digest's byte order. */
function wordsToBytes(words, littleEndian) {
  const out = new Uint8Array(words.length * 4);
  words.forEach((word, i) => {
    for (let j = 0; j < 4; j++) out[i * 4 + j] = (word >>> (8 * (littleEndian ? j : 3 - j))) & 0xff;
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

// MD5's per-round rotation amounts, four to a round, cycling within the round.
const MD5_SHIFT = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

function md5Digest(bytes) {
  const data = padded(bytes, true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89 | 0;
  let c0 = 0x98badcfe | 0;
  let d0 = 0x10325476;
  const m = new Array(16);
  for (let block = 0; block < data.length; block += 64) {
    for (let j = 0; j < 16; j++) m[j] = wordLE(data, block + j * 4);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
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
      const sum = (a + f + MD5_K[i] + m[g]) | 0;
      a = d;
      d = c;
      c = b;
      b = (b + rotl(sum, MD5_SHIFT[(i >> 4) * 4 + (i & 3)])) | 0;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }
  return wordsToBytes([a0, b0, c0, d0], true);
}

function sha1Digest(bytes) {
  const data = padded(bytes, false);
  const h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476, 0xc3d2e1f0 | 0];
  const w = new Array(80);
  for (let block = 0; block < data.length; block += 64) {
    for (let j = 0; j < 16; j++) w[j] = wordBE(data, block + j * 4);
    for (let j = 16; j < 80; j++) w[j] = rotl(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);
    let [a, b, c, d, e] = h;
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
        k = 0x8f1bbcdc | 0;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6 | 0;
      }
      const temp = (rotl(a, 5) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
  }
  return wordsToBytes(h, false);
}

// SHA-256's initial hash values: the fractional parts of the square roots of the first 8 primes, times 2^32.
const SHA256_H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

// SHA-256's round constants: the fractional parts of the cube roots of the first 64 primes, times 2^32.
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

function sha256Digest(bytes) {
  const data = padded(bytes, false);
  const h = SHA256_H.map((word) => word | 0);
  const w = new Array(64);
  for (let block = 0; block < data.length; block += 64) {
    for (let j = 0; j < 16; j++) w[j] = wordBE(data, block + j * 4);
    for (let j = 16; j < 64; j++) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const bigS1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + bigS1 + ch + SHA256_K[i] + w[i]) | 0;
      const bigS0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (bigS0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    const round = [a, b, c, d, e, f, g, hh];
    for (let j = 0; j < 8; j++) h[j] = (h[j] + round[j]) | 0;
  }
  return wordsToBytes(h, false);
}

/** digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` under md5, sha1 or sha256. */
export function digest(algorithm, bytes) {
  if (algorithm === 'md5') return md5Digest(bytes);
  if (algorithm === 'sha1') return sha1Digest(bytes);
  if (algorithm === 'sha256') return sha256Digest(bytes);
  throw new InternalError(`no digest algorithm ${algorithm}`);
}

function hashBuiltin(name, algorithm) {
  return (args) => {
    const text = operandOf(name, 1, args[0], 'string');
    let out = '';
    for (const byte of digest(algorithm, utf8Bytes(text))) out += byte.toString(16).padStart(2, '0');
    return out;
  };
}

defineBuiltin('crypto.md5', { fn: hashBuiltin('crypto.md5', 'md5') });
defineBuiltin('crypto.sha1', { fn: hashBuiltin('crypto.sha1', 'sha1') });
defineBuiltin('crypto.sha256', { fn: hashBuiltin('crypto.sha256', 'sha256') });
