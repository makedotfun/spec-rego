// L087-hmac: SHA-512 and SHA-384 (FIPS 180-4) over bytes, 64-bit big-endian words, 80 rounds.
// Words are bigint values masked to 64 bits.
const MASK = (1n << 64n) - 1n;
const KHEX = [
  '428a2f98d728ae22', '7137449123ef65cd', 'b5c0fbcfec4d3b2f', 'e9b5dba58189dbbc',
  '3956c25bf348b538', '59f111f1b605d019', '923f82a4af194f9b', 'ab1c5ed5da6d8118',
  'd807aa98a3030242', '12835b0145706fbe', '243185be4ee4b28c', '550c7dc3d5ffb4e2',
  '72be5d74f27b896f', '80deb1fe3b1696b1', '9bdc06a725c71235', 'c19bf174cf692694',
  'e49b69c19ef14ad2', 'efbe4786384f25e3', '0fc19dc68b8cd5b5', '240ca1cc77ac9c65',
  '2de92c6f592b0275', '4a7484aa6ea6e483', '5cb0a9dcbd41fbd4', '76f988da831153b5',
  '983e5152ee66dfab', 'a831c66d2db43210', 'b00327c898fb213f', 'bf597fc7beef0ee4',
  'c6e00bf33da88fc2', 'd5a79147930aa725', '06ca6351e003826f', '142929670a0e6e70',
  '27b70a8546d22ffc', '2e1b21385c26c926', '4d2c6dfc5ac42aed', '53380d139d95b3df',
  '650a73548baf63de', '766a0abb3c77b2a8', '81c2c92e47edaee6', '92722c851482353b',
  'a2bfe8a14cf10364', 'a81a664bbc423001', 'c24b8b70d0f89791', 'c76c51a30654be30',
  'd192e819d6ef5218', 'd69906245565a910', 'f40e35855771202a', '106aa07032bbd1b8',
  '19a4c116b8d2d0c8', '1e376c085141ab53', '2748774cdf8eeb99', '34b0bcb5e19b48a8',
  '391c0cb3c5c95a63', '4ed8aa4ae3418acb', '5b9cca4f7763e373', '682e6ff3d6b2b8a3',
  '748f82ee5defb2fc', '78a5636f43172f60', '84c87814a1f0ab72', '8cc702081a6439ec',
  '90befffa23631e28', 'a4506cebde82bde9', 'bef9a3f7b2c67915', 'c67178f2e372532b',
  'ca273eceea26619c', 'd186b8c721c0c207', 'eada7dd6cde0eb1e', 'f57d4f7fee6ed178',
  '06f067aa72176fba', '0a637dc5a2c898a6', '113f9804bef90dae', '1b710b35131c471b',
  '28db77f523047d84', '32caab7b40c72493', '3c9ebe0a15c9bebc', '431d67c49c100d4c',
  '4cc5d4becb3e42b6', '597f299cfc657e2a', '5fcb6fab3ad6faec', '6c44198c4a475817',
];
const K = KHEX.map((h) => BigInt(`0x${h}`));
const H512 = [
  '6a09e667f3bcc908', 'bb67ae8584caa73b', '3c6ef372fe94f82b', 'a54ff53a5f1d36f1',
  '510e527fade682d1', '9b05688c2b3e6c1f', '1f83d9abfb41bd6b', '5be0cd19137e2179',
].map((h) => BigInt(`0x${h}`));
const H384 = [
  'cbbb9d5dc1059ed8', '629a292a367cd507', '9159015a3070dd17', '152fecd8f70e5939',
  '67332667ffc00b31', '8eb44a8768581511', 'db0c2e0d64f98fa7', '47b5481dbefa4fa4',
].map((h) => BigInt(`0x${h}`));

const rotr = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & MASK;
const sigmaA = (x) => rotr(x, 28) ^ rotr(x, 34) ^ rotr(x, 39);
const sigmaB = (x) => rotr(x, 14) ^ rotr(x, 18) ^ rotr(x, 41);
const sigmaC = (x) => rotr(x, 1) ^ rotr(x, 8) ^ (x >> 7n);
const sigmaD = (x) => rotr(x, 19) ^ rotr(x, 61) ^ (x >> 6n);
const ch = (x, y, z) => (x & y) ^ (~x & MASK & z);
const maj = (x, y, z) => (x & y) ^ (x & z) ^ (y & z);

function readWords(bytes, off) {
  const w = [];
  for (let i = 0; i < 16; i += 1) {
    let v = 0n;
    const p = off + i * 8;
    for (let j = 0; j < 8; j += 1) v = (v << 8n) | BigInt(bytes[p + j]);
    w.push(v);
  }
  return w;
}

function schedule(bytes, off) {
  const w = readWords(bytes, off);
  for (let i = 16; i < 80; i += 1) {
    const lo = sigmaC(w[i - 15]);
    const hi = sigmaD(w[i - 2]);
    w[i] = (hi + w[i - 7] + lo + w[i - 16]) & MASK;
  }
  return w;
}

function compress(state, bytes, off) {
  const w = schedule(bytes, off);
  const v = state.slice();
  for (let i = 0; i < 80; i += 1) {
    const t1 = (v[7] + sigmaB(v[4]) + ch(v[4], v[5], v[6]) + K[i] + w[i]) & MASK;
    const t2 = (sigmaA(v[0]) + maj(v[0], v[1], v[2])) & MASK;
    v[7] = v[6];
    v[6] = v[5];
    v[5] = v[4];
    v[4] = (v[3] + t1) & MASK;
    v[3] = v[2];
    v[2] = v[1];
    v[1] = v[0];
    v[0] = (t1 + t2) & MASK;
  }
  for (let i = 0; i < 8; i += 1) state[i] = (state[i] + v[i]) & MASK;
}

function padded(bytes) {
  const len = bytes.length;
  const zeroCount = (111 - (len % 128) + 128) % 128;
  const out = new Uint8Array(len + 17 + zeroCount);
  for (let k = 0; k < len; k += 1) out[k] = bytes[k];
  out[len] = 0x80;
  const bits = BigInt(len) * 8n;
  const at = out.length - 16;
  for (let k = 0; k < 16; k += 1) out[at + 15 - k] = Number((bits >> BigInt(8 * k)) & 0xffn);
  return out;
}

function hash(init, outBytes, bytes) {
  const state = init.slice();
  const data = padded(bytes);
  for (let off = 0; off < data.length; off += 128) compress(state, data, off);
  const out = new Uint8Array(outBytes);
  for (let i = 0; i < outBytes / 8; i += 1) {
    const v = state[i];
    for (let j = 0; j < 8; j += 1) out[i * 8 + j] = Number((v >> BigInt(56 - 8 * j)) & 0xffn);
  }
  return out;
}

/** SHA-512 of `bytes` as a 64-byte Uint8Array. */
export function sha512(bytes) {
  return hash(H512, 64, bytes);
}

/** SHA-384 of `bytes` as a 48-byte Uint8Array. */
export function sha384(bytes) {
  return hash(H384, 48, bytes);
}
