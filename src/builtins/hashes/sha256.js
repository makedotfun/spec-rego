// L086-hashes: SHA-256 (FIPS 180-4) over bytes, big-endian words, 64 rounds.
import { addState, bigEndianWords, padMessage, wordsToBytes } from './bytes.js';

const KHEX = [
  '428a2f98', '71374491', 'b5c0fbcf', 'e9b5dba5', '3956c25b', '59f111f1', '923f82a4', 'ab1c5ed5',
  'd807aa98', '12835b01', '243185be', '550c7dc3', '72be5d74', '80deb1fe', '9bdc06a7', 'c19bf174',
  'e49b69c1', 'efbe4786', '0fc19dc6', '240ca1cc', '2de92c6f', '4a7484aa', '5cb0a9dc', '76f988da',
  '983e5152', 'a831c66d', 'b00327c8', 'bf597fc7', 'c6e00bf3', 'd5a79147', '06ca6351', '14292967',
  '27b70a85', '2e1b2138', '4d2c6dfc', '53380d13', '650a7354', '766a0abb', '81c2c92e', '92722c85',
  'a2bfe8a1', 'a81a664b', 'c24b8b70', 'c76c51a3', 'd192e819', 'd6990624', 'f40e3585', '106aa070',
  '19a4c116', '1e376c08', '2748774c', '34b0bcb5', '391c0cb3', '4ed8aa4a', '5b9cca4f', '682e6ff3',
  '748f82ee', '78a5636f', '84c87814', '8cc70208', '90befffa', 'a4506ceb', 'bef9a3f7', 'c67178f2',
];
const K = KHEX.map((h) => parseInt(h, 16));
const H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

const rotr = (x, s) => (x >>> s) | (x << (32 - s));
const bigSigma0 = (x) => (rotr(x, 2) ^ rotr(x, 13) ^ rotr(x, 22)) >>> 0;
const bigSigma1 = (x) => (rotr(x, 6) ^ rotr(x, 11) ^ rotr(x, 25)) >>> 0;
const smallSigma0 = (x) => (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
const smallSigma1 = (x) => (rotr(x, 17) ^ rotr(x, 19) ^ (x >>> 10)) >>> 0;
const choose = (x, y, z) => ((x & y) ^ (~x & z)) >>> 0;
const majority = (x, y, z) => ((x & y) ^ (x & z) ^ (y & z)) >>> 0;

function schedule(bytes, off) {
  const w = bigEndianWords(bytes, off, 16);
  for (let i = 16; i < 64; i += 1) {
    w.push((smallSigma1(w[i - 2]) + w[i - 7] + smallSigma0(w[i - 15]) + w[i - 16]) >>> 0);
  }
  return w;
}

function block(state, bytes, off) {
  const w = schedule(bytes, off);
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i += 1) {
    const t1 = (h + bigSigma1(e) + choose(e, f, g) + K[i] + w[i]) >>> 0;
    const t2 = (bigSigma0(a) + majority(a, b, c)) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  addState(state, [a, b, c, d, e, f, g, h]);
}

/** SHA-256 of `bytes` as a 32-byte Uint8Array. */
export function sha256(bytes) {
  const state = H0.slice();
  const data = padMessage(bytes, true);
  for (let off = 0; off < data.length; off += 64) block(state, data, off);
  return wordsToBytes(state, true);
}
