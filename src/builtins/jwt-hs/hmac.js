// L089-jwt-hs: the HMAC-SHA machinery io.jwt.verify_hs256/384/512 needs. Its row is in DESIGN.md "Leaves".
//
// Plain JavaScript SHA-256 and SHA-512/384 (FIPS 180-4) with HMAC (RFC 2104), because the parent leaf
// L087-hmac has not landed on the campaign head and no dependency or node:crypto may be used. 64-byte blocks
// for SHA-256, 128-byte blocks and masked BigInt 64-bit words for SHA-512; Merkle-Damgard padding with the
// big-endian bit length last (8 bytes, 16 for SHA-512). No constant table is written out: the SHA values are
// fractional parts of square / cube roots of the first primes, taken exactly by a BigInt integer root
// (SHA-384's initial values skip eight primes), so no literal is large and no table can be mistyped.

const MASK64 = (1n << 64n) - 1n;
const rotr32 = (x, n) => (x >>> n) | (x << (32 - n));
const rotr64 = (x, n) => ((x >> n) | (x << (64n - n))) & MASK64;

// The UTF-8 bytes of a Rego string. Values are well-formed (a lone surrogate escape reads as
// U+FFFD), so the surrogate arm is belt and braces, answering U+FFFD's bytes as Go's range would.

export function utf8(text) {
  const bytes = [];
  for (let i = 0; i < text.length;) {
    let cp = text.codePointAt(i);
    i += cp > 0xffff ? 2 : 1;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return Uint8Array.from(bytes);
}

function firstPrimes(count) {
  const primes = [];
  for (let candidate = 2; primes.length < count; candidate++) {
    if (primes.every((p) => p * p > candidate || candidate % p !== 0)) primes.push(candidate);
  }
  return primes;
}

// floor(value ** (1 / degree)) for a BigInt value, by Newton iteration from above.
function integerRoot(value, degree) {
  const d = BigInt(degree);
  let x = 1n << BigInt(Math.ceil(value.toString(2).length / degree));
  let y = ((d - 1n) * x + value / x ** (d - 1n)) / d;
  while (y < x) { x = y; y = ((d - 1n) * x + value / x ** (d - 1n)) / d; }
  while (x ** d > value) x -= 1n;
  while ((x + 1n) ** d <= value) x += 1n;
  return x;
}

// The first `bits` bits of the fractional parts of the `degree`-th roots of `count` primes after
// `skip` primes: SHA initial values (square roots; SHA-384 skips 8) and round constants (cube).
function rootConstants(count, degree, bits, skip = 0) {
  const mask = (1n << BigInt(bits)) - 1n;
  return firstPrimes(skip + count).slice(skip)
    .map((p) => integerRoot(BigInt(p) << BigInt(degree * bits), degree) & mask);
}

const SHA256_H = rootConstants(8, 2, 32).map(Number);
const SHA256_K = rootConstants(64, 3, 32).map(Number);
const SHA512_H = rootConstants(8, 2, 64);
const SHA384_H = rootConstants(8, 2, 64, 8);
const SHA512_K = rootConstants(80, 3, 64);

// `bytes` padded to whole blocks: 0x80, zeros, the bit length in the last `lengthSize` bytes.
function padded(bytes, blockSize, lengthSize, little) {
  const total = Math.ceil((bytes.length + 1 + lengthSize) / blockSize) * blockSize;
  const out = new Uint8Array(total);
  out.set(bytes);
  out[bytes.length] = 0x80;
  let bits = BigInt(bytes.length) * 8n;
  for (let i = 0; i < lengthSize; i++, bits >>= 8n) {
    out[little ? total - lengthSize + i : total - 1 - i] = Number(bits & 255n);
  }
  return out;
}

// The sixteen 32-bit words of the block at `offset`, and state words back to bytes, in byte order.
function blockWords(block, offset, little) {
  const w = new Uint32Array(16);
  for (let i = 0; i < 16; i++) {
    const j = offset + i * 4;
    w[i] = little ? block[j] | (block[j + 1] << 8) | (block[j + 2] << 16) | (block[j + 3] << 24)
      : (block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3];
  }
  return w;
}

function stateBytes(state, little) {
  const out = new Uint8Array(state.length * 4);
  state.forEach((word, i) => {
    for (let j = 0; j < 4; j++) out[i * 4 + j] = (word >>> (little ? j * 8 : (3 - j) * 8)) & 0xff;
  });
  return out;
}

function sha256Digest(bytes) {
  const data = padded(bytes, 64, 8, false);
  const state = [...SHA256_H];
  for (let offset = 0; offset < data.length; offset += 64) {
    const w = new Uint32Array(64);
    w.set(blockWords(data, offset, false));
    for (let i = 16; i < 64; i++) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) + ((e & f) ^ (~e & g))
        + SHA256_K[i] + w[i]) | 0;
      const t2 = ((rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [a, b, c, d, e, f, g, h] = [(t1 + t2) | 0, a, b, c, (d + t1) | 0, e, f, g];
    }
    [a, b, c, d, e, f, g, h].forEach((word, i) => { state[i] = (state[i] + word) | 0; });
  }
  return stateBytes(state, false);
}

// SHA-512, or SHA-384 with SHA384_H and six output words.
function sha512Digest(bytes, initial, outWords) {
  const data = padded(bytes, 128, 16, false);
  const state = [...initial];
  for (let offset = 0; offset < data.length; offset += 128) {
    const w = new Array(80);
    for (let i = 0; i < 16; i++) {
      let word = 0n;
      for (let j = 0; j < 8; j++) word = (word << 8n) | BigInt(data[offset + i * 8 + j]);
      w[i] = word;
    }
    for (let i = 16; i < 80; i++) {
      const x = w[i - 15], y = w[i - 2];
      const s0 = rotr64(x, 1n) ^ rotr64(x, 8n) ^ (x >> 7n);
      const s1 = rotr64(y, 19n) ^ rotr64(y, 61n) ^ (y >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & MASK64;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 80; i++) {
      const t1 = (h + (rotr64(e, 14n) ^ rotr64(e, 18n) ^ rotr64(e, 41n)) + ((e & f) ^ (~e & g))
        + SHA512_K[i] + w[i]) & MASK64;
      const t2 = ((rotr64(a, 28n) ^ rotr64(a, 34n) ^ rotr64(a, 39n))
        + ((a & b) ^ (a & c) ^ (b & c))) & MASK64;
      [a, b, c, d, e, f, g, h] = [(t1 + t2) & MASK64, a, b, c, (d + t1) & MASK64, e, f, g];
    }
    [a, b, c, d, e, f, g, h].forEach((word, i) => { state[i] = (state[i] + word) & MASK64; });
  }
  const out = new Uint8Array(outWords * 8);
  for (let i = 0; i < outWords; i++) {
    for (let j = 0; j < 8; j++) out[i * 8 + j] = Number((state[i] >> BigInt(56 - j * 8)) & 255n);
  }
  return out;
}

const ALGORITHMS = {
  sha256: { block: 64, digest: sha256Digest },
  sha384: { block: 128, digest: (bytes) => sha512Digest(bytes, SHA384_H, 6) },
  sha512: { block: 128, digest: (bytes) => sha512Digest(bytes, SHA512_H, 8) },
};

/**
 * hmac(algorithm, key, message): the HMAC (a Uint8Array) of the bytes `message` under the bytes
 * `key`, for algorithm 'sha256', 'sha384' or 'sha512'. Neither input is changed.
 */
export function hmac(algorithm, key, message) {
  if (!Object.hasOwn(ALGORITHMS, algorithm)) throw new Error(`hmac: unknown algorithm ${algorithm}`);
  const { block, digest } = ALGORITHMS[algorithm];
  const effective = key.length > block ? digest(key) : key;
  const inner = new Uint8Array(block + message.length), outer = new Uint8Array(block);
  for (let i = 0; i < block; i++) {
    const keyByte = i < effective.length ? effective[i] : 0;
    inner[i] = keyByte ^ 0x36;
    outer[i] = keyByte ^ 0x5c;
  }
  inner.set(message, block);
  const innerDigest = digest(inner);
  const outerInput = new Uint8Array(block + innerDigest.length);
  outerInput.set(outer); outerInput.set(innerDigest, block);
  return digest(outerInput);
}
