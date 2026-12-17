// L086-hashes: MD5 (RFC 1321) over bytes, little-endian words, 64 rounds.
import { addState, littleEndianWords, padMessage, rotl32, wordsToBytes } from './bytes.js';

const KHEX = [
  'd76aa478', 'e8c7b756', '242070db', 'c1bdceee', 'f57c0faf', '4787c62a', 'a8304613', 'fd469501',
  '698098d8', '8b44f7af', 'ffff5bb1', '895cd7be', '6b901122', 'fd987193', 'a679438e', '49b40821',
  'f61e2562', 'c040b340', '265e5a51', 'e9b6c7aa', 'd62f105d', '02441453', 'd8a1e681', 'e7d3fbc8',
  '21e1cde6', 'c33707d6', 'f4d50d87', '455a14ed', 'a9e3e905', 'fcefa3f8', '676f02d9', '8d2a4c8a',
  'fffa3942', '8771f681', '6d9d6122', 'fde5380c', 'a4beea44', '4bdecfa9', 'f6bb4b60', 'bebfbc70',
  '289b7ec6', 'eaa127fa', 'd4ef3085', '04881d05', 'd9d4d039', 'e6db99e5', '1fa27cf8', 'c4ac5665',
  'f4292244', '432aff97', 'ab9423a7', 'fc93a039', '655b59c3', '8f0ccc92', 'ffeff47d', '85845dd1',
  '6fa87e4f', 'fe2ce6e0', 'a3014314', '4e0811a1', 'f7537e82', 'bd3af235', '2ad7d2bb', 'eb86d391',
];
const K = KHEX.map((h) => parseInt(h, 16));
const S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

function roundInput(i, b, c, d) {
  if (i < 16) return [(b & c) | (~b & d), i];
  if (i < 32) return [(d & b) | (~d & c), (5 * i + 1) % 16];
  if (i < 48) return [b ^ c ^ d, (3 * i + 5) % 16];
  return [c ^ (b | ~d), (7 * i) % 16];
}

function block(state, bytes, off) {
  const m = littleEndianWords(bytes, off, 16);
  let [a, b, c, d] = state;
  for (let i = 0; i < 64; i += 1) {
    const [f, g] = roundInput(i, b, c, d);
    const sum = (a + f + K[i] + m[g]) >>> 0;
    a = d;
    d = c;
    c = b;
    b = (b + rotl32(sum, S[i])) >>> 0;
  }
  addState(state, [a, b, c, d]);
}

/** MD5 of `bytes` as a 16-byte Uint8Array. */
export function md5(bytes) {
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  const data = padMessage(bytes, false);
  for (let off = 0; off < data.length; off += 64) block(state, data, off);
  return wordsToBytes(state, false);
}
