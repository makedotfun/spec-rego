// L086. Rego compatibility with OPA v1.23.0 (The OPA Authors, Apache-2.0,
// see NOTICE.md). Implements RFC 1321 and FIPS 180-4 in ES modules.
// The legacy algorithms are here for existing policies.
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const left = (x, n) => (x << n) | (x >>> (32 - n));
const right = (x, n) => (x >>> n) | (x << (32 - n));
const choose = (x, y, z) => (x & y) ^ (~x & z);
const majority = (x, y, z) => (x & y) ^ (x & z) ^ (y & z);

const IV = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
const MD5_SHIFT = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
// RFC 1321, section 3.4, T[1..64]. Use the exact words independent of
// the host's transcendental functions.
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

function md5(state, w) {
  let [a, b, c, d] = state;
  for (let i = 0; i < 64; i++) {
    const round = i >>> 4;
    let f, k;
    switch (round) {
      case 0: f = choose(b, c, d); k = i; break;
      case 1: f = choose(d, b, c); k = (5 * i + 1) & 15; break;
      case 2: f = b ^ c ^ d; k = (3 * i + 5) & 15; break;
      default: f = c ^ (b | ~d); k = (7 * i) & 15;
    }
    const rotated = left(a + f + w[k] + MD5_K[i], MD5_SHIFT[4 * round + (i & 3)]);
    a = d;
    d = c;
    c = b;
    b = (b + rotated) | 0;
  }
  state[0] += a;
  state[1] += b;
  state[2] += c;
  state[3] += d;
}

const SHA1_K = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6];

function sha1(state, w) {
  let [a, b, c, d, e] = state;
  for (let i = 0; i < 80; i++) {
    if (i >= 16) w[i] = left(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    const round = Math.floor(i / 20);
    let f = b ^ c ^ d;
    if (round === 0) f = choose(b, c, d);
    if (round === 2) f = majority(b, c, d);
    const next = left(a, 5) + f + e + SHA1_K[round] + w[i];
    e = d;
    d = c;
    c = left(b, 30);
    b = a;
    a = next | 0;
  }
  state[0] += a;
  state[1] += b;
  state[2] += c;
  state[3] += d;
  state[4] += e;
}

const SHA256_IV = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];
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

function sha256(state, w) {
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i++) {
    if (i >= 16) {
      const x = w[i - 15], y = w[i - 2];
      const s0 = right(x, 7) ^ right(x, 18) ^ (x >>> 3);
      const s1 = right(y, 17) ^ right(y, 19) ^ (y >>> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    const big0 = right(a, 2) ^ right(a, 13) ^ right(a, 22);
    const big1 = right(e, 6) ^ right(e, 11) ^ right(e, 25);
    const t1 = h + big1 + choose(e, f, g) + SHA256_K[i] + w[i];
    const t2 = big0 + majority(a, b, c);
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  for (const [i, value] of [a, b, c, d, e, f, g, h].entries()) state[i] += value;
}

const algorithms = new Map([
  ['md5', [IV, md5]],
  ['sha1', [[...IV, 0xc3d2e1f0], sha1]],
  ['sha256', [SHA256_IV, sha256]],
]);

/** Digest a Uint8Array (including a view into a larger buffer) to new bytes. */
export function digest(algorithm, bytes) {
  const [initial, compress] = algorithms.get(algorithm);
  const state = new Uint32Array(initial);
  const little = algorithm === 'md5';
  const words = new Uint32Array(80);
  function blocks(view) {
    for (let pos = 0; pos + 64 <= view.byteLength; pos += 64) {
      for (let i = 0; i < 16; i++) words[i] = view.getUint32(pos + 4 * i, little);
      compress(state, words);
    }
  }

  // Process whole blocks in place. Copy only the residual bytes to the
  // final block(s), reserving eight bytes for the original bit length.
  const length = bytes.byteLength;
  blocks(new DataView(bytes.buffer, bytes.byteOffset, length));
  const count = length % 64;
  const tail = new Uint8Array(count < 56 ? 64 : 128);
  tail.set(bytes.subarray(length - count));
  tail[count] = 0x80;
  const view = new DataView(tail.buffer);
  view.setBigUint64(tail.length - 8, BigInt(length) * 8n, little);
  blocks(view);

  const output = new DataView(new ArrayBuffer(state.byteLength));
  state.forEach((word, i) => output.setUint32(4 * i, word, little));
  return new Uint8Array(output.buffer);
}

// The interpreter supplies Unicode text, whereas digest also accepts
// arbitrary bytes. Do not normalize, trim or terminate at U+0000.
function utf8(text) {
  const bytes = new Uint8Array(3 * text.length);
  let n = 0;
  for (const ch of text.toWellFormed()) {
    const c = ch.codePointAt(0);
    if (c < 0x80) {
      bytes[n++] = c;
      continue;
    }
    if (c < 0x800) {
      bytes[n++] = 0xc0 | (c >>> 6);
    } else {
      if (c < 0x10000) {
        bytes[n++] = 0xe0 | (c >>> 12);
      } else {
        bytes[n++] = 0xf0 | (c >>> 18);
        bytes[n++] = 0x80 | ((c >>> 12) & 63);
      }
      bytes[n++] = 0x80 | ((c >>> 6) & 63);
    }
    bytes[n++] = 0x80 | (c & 63);
  }
  return bytes.subarray(0, n);
}

for (const algorithm of algorithms.keys()) {
  const name = 'crypto.' + algorithm;
  defineBuiltin(name, {
    fn([value]) {
      const bytes = utf8(operandOf(name, 1, value, 'string'));
      let hex = '';
      for (const b of digest(algorithm, bytes)) hex += b.toString(16).padStart(2, '0');
      return hex;
    },
  });
}
