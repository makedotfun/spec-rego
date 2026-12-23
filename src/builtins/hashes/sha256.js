// SHA-256 (FIPS 180-4 section 6.2), written from the specification for L086-hashes. The message is padded
// big-endian (blocks.js), each 64-byte block expands to sixty-four big-endian words, and sixty-four steps
// mix them into the eight-word state. All arithmetic is modulo 2^32, which JavaScript's signed 32-bit
// bitwise operators and exact double sums give directly.

import { bytesOfWords, padded, rotateLeft, wordAt } from './blocks.js';

// The sixty-four constants of FIPS 180-4 section 4.2.2: the first 32 bits of the fractional parts of the
// cube roots of the first sixty-four primes.
const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** `word` rotated right by `bits` within 32 bits (FIPS 180-4 section 3.2, ROTR). */
function rotateRight(word, bits) {
  return rotateLeft(word, 32 - bits);
}

/** The sixty-four schedule words of the block of `message` at `block` (FIPS 180-4 6.2.2, step 1). */
function schedule(message, block) {
  const w = Array.from({ length: 16 }, (_, i) => wordAt(message, block + i * 4, false));
  for (let i = 16; i < 64; i++) {
    const s0 = rotateRight(w[i - 15], 7) ^ rotateRight(w[i - 15], 18) ^ (w[i - 15] >>> 3);
    const s1 = rotateRight(w[i - 2], 17) ^ rotateRight(w[i - 2], 19) ^ (w[i - 2] >>> 10);
    w.push((w[i - 16] + s0 + w[i - 7] + s1) | 0);
  }
  return w;
}

/** One compression of the block at `block` into `state`, in place (FIPS 180-4 6.2.2, steps 2 to 4). */
function compress(state, message, block) {
  const w = schedule(message, block);
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i++) {
    const bigS1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
    const choose = (e & f) ^ (~e & g);
    const temp1 = (h + bigS1 + choose + K[i] + w[i]) | 0;
    const bigS0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
    const majority = (a & b) ^ (a & c) ^ (b & c);
    const temp2 = (bigS0 + majority) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + temp1) | 0;
    d = c;
    c = b;
    b = a;
    a = (temp1 + temp2) | 0;
  }
  [a, b, c, d, e, f, g, h].forEach((word, i) => {
    state[i] = (state[i] + word) | 0;
  });
}

/** The 32-byte SHA-256 digest of `bytes` (a Uint8Array). */
export function sha256Digest(bytes) {
  const message = padded(bytes, false);
  // The initial hash value of FIPS 180-4 section 5.3.3, as signed 32-bit words.
  const state = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ].map((w) => w | 0);
  for (let block = 0; block < message.length; block += 64) compress(state, message, block);
  return bytesOfWords(state, false);
}
