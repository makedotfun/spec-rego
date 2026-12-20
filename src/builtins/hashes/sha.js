// L086-hashes: SHA-1 and SHA-256 (FIPS 180-4) over a byte string, in plain JavaScript. Both pad big-endian,
// expand each 64-byte block into a word schedule and run their rounds over it; the final state, written
// big-endian, is the digest. SHA-256's initial state is the fractional parts of the square roots of the
// first eight primes and its round constants those of the cube roots of the first sixty-four, scaled by 2^32.

import { add, blockWords, padded, rotl, rotr, wordsBytes } from './words.js';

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

/** The round function and constant of SHA-1 step `i` over the state words `b`, `c`, `d`. */
function sha1Step(i, b, c, d) {
  if (i < 20) return [(b & c) | (~b & d), 0x5a827999];
  if (i < 40) return [b ^ c ^ d, 0x6ed9eba1];
  if (i < 60) return [(b & c) | (b & d) | (c & d), 0x8f1bbcdc];
  return [b ^ c ^ d, 0xca62c1d6];
}

/** The 20-byte SHA-1 digest of `bytes` (a Uint8Array). */
export function sha1Digest(bytes) {
  const data = padded(bytes, false);
  let state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let offset = 0; offset < data.length; offset += 64) {
    const words = blockWords(data, offset, false);
    for (let i = 16; i < 80; i += 1) {
      words.push(rotl(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1));
    }
    let [a, b, c, d, e] = state;
    for (let i = 0; i < 80; i += 1) {
      const [mixed, constant] = sha1Step(i, b, c, d);
      const next = add(rotl(a, 5), mixed, e, constant, words[i]);
      [a, b, c, d, e] = [next, a, rotl(b, 30), c, d];
    }
    state = state.map((word, i) => add(word, [a, b, c, d, e][i]));
  }
  return wordsBytes(state, false);
}

/** The 32-byte SHA-256 digest of `bytes` (a Uint8Array). */
export function sha256Digest(bytes) {
  const data = padded(bytes, false);
  let state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let offset = 0; offset < data.length; offset += 64) {
    const words = blockWords(data, offset, false);
    for (let i = 16; i < 64; i += 1) {
      const x = words[i - 15];
      const y = words[i - 2];
      const small0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
      const small1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
      words.push(add(words[i - 16], small0, words[i - 7], small1));
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i += 1) {
      const big1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temp1 = add(h, big1, choose, SHA256_K[i], words[i]);
      const big0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = add(big0, majority);
      [a, b, c, d, e, f, g, h] = [add(temp1, temp2), a, b, c, add(d, temp1), e, f, g];
    }
    state = state.map((word, i) => add(word, [a, b, c, d, e, f, g, h][i]));
  }
  return wordsBytes(state, false);
}
