// MD5 (RFC 1321), SHA-1 (RFC 3174) and SHA-2 (FIPS 180-4: SHA-256, SHA-384, SHA-512) in plain JavaScript over a
// Uint8Array of bytes. The SHA-2 round constants and initial values are the fractional bits of the roots of the
// first primes, computed exactly here with bigints rather than copied.

const PRIMES = [];
for (let n = 2; PRIMES.length < 80; n += 1) if (PRIMES.every((p) => n % p !== 0)) PRIMES.push(n);

// floor of the k-th root of the bigint n.
function root(n, k) {
  let lo = 0n;
  let hi = 1n << BigInt(Math.ceil(n.toString(2).length / k) + 1);
  while (lo < hi) {
    const mid = (lo + hi + 1n) >> 1n;
    if (mid ** BigInt(k) <= n) lo = mid;
    else hi = mid - 1n;
  }
  return lo;
}

// The first `bits` fractional bits of the k-th root of p.
const fraction = (p, k, bits) => root(BigInt(p) << BigInt(k * bits), k) & ((1n << BigInt(bits)) - 1n);

const K256 = PRIMES.slice(0, 64).map((p) => Number(fraction(p, 3, 32)));
const H256 = PRIMES.slice(0, 8).map((p) => Number(fraction(p, 2, 32)));
const K512 = PRIMES.map((p) => fraction(p, 3, 64));
const H512 = PRIMES.slice(0, 8).map((p) => fraction(p, 2, 64));
const H384 = PRIMES.slice(8, 16).map((p) => fraction(p, 2, 64));

const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
const MASK64 = (1n << 64n) - 1n;
const rotr64 = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & MASK64;

// The message padded to whole blocks: 0x80, zeros, then the bit length in `lenBytes` bytes (big-endian unless
// `little`).
function padded(bytes, blockSize, lenBytes, little) {
  const total = Math.ceil((bytes.length + 1 + lenBytes) / blockSize) * blockSize;
  const out = new Uint8Array(total);
  out.set(bytes);
  out[bytes.length] = 0x80;
  let bits = BigInt(bytes.length) * 8n;
  for (let i = 0; i < lenBytes; i += 1) {
    out[little ? total - lenBytes + i : total - 1 - i] = Number(bits & 255n);
    bits >>= 8n;
  }
  return out;
}

const word32 = (block, i, little) => (little
  ? (block[i] | (block[i + 1] << 8) | (block[i + 2] << 16) | (block[i + 3] << 24)) >>> 0
  : ((block[i] << 24) | (block[i + 1] << 16) | (block[i + 2] << 8) | block[i + 3]) >>> 0);

function words32(bytes, offset, little) {
  const w = new Uint32Array(16);
  for (let i = 0; i < 16; i += 1) w[i] = word32(bytes, offset + 4 * i, little);
  return w;
}

function bytes32(words, little) {
  const out = new Uint8Array(words.length * 4);
  words.forEach((w, i) => {
    for (let k = 0; k < 4; k += 1) out[4 * i + k] = (w >>> (little ? 8 * k : 24 - 8 * k)) & 255;
  });
  return out;
}

export function md5(bytes) {
  const msg = padded(bytes, 64, 8, true);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let off = 0; off < msg.length; off += 64) {
    const m = words32(msg, off, true);
    let [a, b, c, d] = h;
    for (let i = 0; i < 64; i += 1) {
      let f;
      let g;
      if (i < 16) [f, g] = [(b & c) | (~b & d), i];
      else if (i < 32) [f, g] = [(d & b) | (~d & c), (5 * i + 1) % 16];
      else if (i < 48) [f, g] = [b ^ c ^ d, (3 * i + 5) % 16];
      else [f, g] = [c ^ (b | ~d), (7 * i) % 16];
      const sum = (f + a + MD5_K[i] + m[g]) >>> 0;
      [a, d, c] = [d, c, b];
      b = (b + rotl(sum, MD5_S[(i >> 4) * 4 + (i & 3)])) >>> 0;
    }
    [a, b, c, d].forEach((v, i) => { h[i] = (h[i] + v) >>> 0; });
  }
  return bytes32(h, true);
}

export function sha1(bytes) {
  const msg = padded(bytes, 64, 8, false);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let off = 0; off < msg.length; off += 64) {
    const w = new Uint32Array(80);
    w.set(words32(msg, off, false));
    for (let i = 16; i < 80; i += 1) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i += 1) {
      let f;
      let k;
      if (i < 20) [f, k] = [(b & c) | (~b & d), 0x5a827999];
      else if (i < 40) [f, k] = [b ^ c ^ d, 0x6ed9eba1];
      else if (i < 60) [f, k] = [(b & c) | (b & d) | (c & d), 0x8f1bbcdc];
      else [f, k] = [b ^ c ^ d, 0xca62c1d6];
      const t = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      [e, d, c, b, a] = [d, c, rotl(b, 30), a, t];
    }
    [a, b, c, d, e].forEach((v, i) => { h[i] = (h[i] + v) >>> 0; });
  }
  return bytes32(h, false);
}

export function sha256(bytes) {
  const msg = padded(bytes, 64, 8, false);
  const h = Uint32Array.from(H256);
  for (let off = 0; off < msg.length; off += 64) {
    const w = new Uint32Array(64);
    w.set(words32(msg, off, false));
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      [hh, g, f, e, d, c, b, a] = [g, f, e, (d + t1) >>> 0, c, b, a, (t1 + t2) >>> 0];
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => { h[i] = (h[i] + v) >>> 0; });
  }
  return bytes32(Array.from(h), false);
}

function word64(block, i) {
  let w = 0n;
  for (let k = 0; k < 8; k += 1) w = (w << 8n) | BigInt(block[i + k]);
  return w;
}

function sha512Core(bytes, init, outWords) {
  const msg = padded(bytes, 128, 16, false);
  const h = [...init];
  for (let off = 0; off < msg.length; off += 128) {
    const w = new Array(80);
    for (let i = 0; i < 16; i += 1) w[i] = word64(msg, off + 8 * i);
    for (let i = 16; i < 80; i += 1) {
      const s0 = rotr64(w[i - 15], 1) ^ rotr64(w[i - 15], 8) ^ (w[i - 15] >> 7n);
      const s1 = rotr64(w[i - 2], 19) ^ rotr64(w[i - 2], 61) ^ (w[i - 2] >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & MASK64;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 80; i += 1) {
      const t1 = (hh + (rotr64(e, 14) ^ rotr64(e, 18) ^ rotr64(e, 41)) + ((e & f) ^ (~e & MASK64 & g)) + K512[i] + w[i]) & MASK64;
      const t2 = ((rotr64(a, 28) ^ rotr64(a, 34) ^ rotr64(a, 39)) + ((a & b) ^ (a & c) ^ (b & c))) & MASK64;
      [hh, g, f, e, d, c, b, a] = [g, f, e, (d + t1) & MASK64, c, b, a, (t1 + t2) & MASK64];
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => { h[i] = (h[i] + v) & MASK64; });
  }
  const out = new Uint8Array(outWords * 8);
  for (let i = 0; i < outWords; i += 1) {
    for (let k = 0; k < 8; k += 1) out[8 * i + k] = Number((h[i] >> BigInt(56 - 8 * k)) & 255n);
  }
  return out;
}

export const sha512 = (bytes) => sha512Core(bytes, H512, 8);
export const sha384 = (bytes) => sha512Core(bytes, H384, 6);
