// L086-hashes: SHA-256 (FIPS 180-4) in plain JavaScript. Both tables are computed at load from the primes, so no
// constant table is written out: K[i] is the fractional part of the cube root of the (i + 1)-th prime times 2^32,
// and the initial state is the fractional part of the square root of the first eight primes times 2^32.

import { addState, loadWords, rotr, runDigest } from './common.js';

/** The first `n` primes, by trial division. */
function firstPrimes(n) {
  const primes = [];
  let candidate = 2;
  while (primes.length < n) {
    let prime = true;
    for (const p of primes) {
      if (p * p > candidate) break;
      if (candidate % p === 0) {
        prime = false;
        break;
      }
    }
    if (prime) primes.push(candidate);
    candidate += 1;
  }
  return primes;
}

/** floor(frac(x) * 2^32): the fractional part of `x` scaled to a 32-bit word. */
function fracWord(x) {
  return Math.floor((x - Math.floor(x)) * 4294967296);
}

const PRIMES = firstPrimes(64);
/** K[i]: the cube root of the (i + 1)-th prime, fractional part times 2^32. */
const K = PRIMES.map((p) => fracWord(Math.cbrt(p)));
/** The initial state: the square root of the first eight primes, fractional part times 2^32. */
const H0 = PRIMES.slice(0, 8).map((p) => fracWord(Math.sqrt(p)));

/** One 64-step compression of the block at `off` of `buf` into `state` (eight words, mutated in place). */
function processBlock(state, buf, off) {
  const w = loadWords(buf, off, true);
  for (let i = 16; i < 64; i++) {
    const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
    const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
    w[i] = (s0 + w[i - 7] + s1 + w[i - 16]) | 0;
  }
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i++) {
    const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const ch = (e & f) ^ (~e & g);
    const t1 = (h + s1 + ch + K[i] + w[i]) | 0;
    const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (s0 + maj) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  addState(state, [a, b, c, d, e, f, g, h]);
}

/** The SHA-256 digest of `bytes`, as 32 bytes. */
export function sha256(bytes) {
  return runDigest(bytes, true, H0, processBlock);
}
