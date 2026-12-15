// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512 and crypto.hmac.equal. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's topdown/crypto.go takes (message, key), both strings, HMACs the message's UTF-8 bytes under
// the key's (RFC 2104: a key longer than the hash's block is hashed first, then zero-padded to the block and
// XORed with 0x36 inner / 0x5c outer), and answers lowercase hex. crypto.hmac.equal hex-decodes both operands
// as Go's encoding/hex does -- either case; an invalid byte or odd length is an eval_builtin_error in Go's
// words -- and compares the decoded bytes, so different lengths are false and uppercase equals lowercase. A
// non-string operand is an eval_type_error. The four hashes are plain JavaScript here (MD5 RFC 1321, the SHAs
// FIPS 180-4) because this leaf is self-contained and SHA-512 is no other leaf's: 64-byte blocks for MD5/SHA-1/
// SHA-256, 128-byte blocks and masked BigInt 64-bit words for SHA-512, Merkle-Damgard padding with the bit
// length last (8 bytes, little-endian for MD5, big-endian otherwise; 16 bytes for SHA-512). No constant table
// is written out: MD5's are floor(abs(sin(i + 1)) * 2^32) and the SHA values are fractional parts of square /
// cube roots of the first primes, taken exactly by a BigInt integer root, so no literal is large and no table
// can be mistyped. hmac(algorithm, key, message) is the raw-bytes export L089-jwt-hs builds on; it also takes
// 'sha384' (SHA-512's machinery, own initial values, 48 bytes out), which io.jwt.verify_hs384 needs.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const MASK64 = (1n << 64n) - 1n;
const rotl32 = (x, n) => (x << n) | (x >>> (32 - n));
const rotr32 = (x, n) => (x >>> n) | (x << (32 - n));
const rotr64 = (x, n) => ((x >> n) | (x << (64n - n))) & MASK64;

// The UTF-8 bytes of a Rego string. Values are well-formed (a lone surrogate escape reads as
// U+FFFD), so the surrogate arm is belt and braces, answering U+FFFD's bytes as Go's range would.
function utf8(text) {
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
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296));
const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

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

function md5Digest(bytes) {
  const data = padded(bytes, 64, 8, true);
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let offset = 0; offset < data.length; offset += 64) {
    const m = blockWords(data, offset, true);
    let [a, b, c, d] = state;
    for (let round = 0; round < 4; round++) {
      for (let i = 0; i < 16; i++) {
        let f, g;
        if (round === 0) { f = (b & c) | (~b & d); g = i; }
        else if (round === 1) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
        else if (round === 2) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
        else { f = c ^ (b | ~d); g = (7 * i) % 16; }
        const sum = (a + f + MD5_K[round * 16 + i] + m[g]) | 0;
        [a, b, c, d] = [d, (b + rotl32(sum, MD5_SHIFTS[round * 4 + (i % 4)])) | 0, b, c];
      }
    }
    [a, b, c, d].forEach((word, i) => { state[i] = (state[i] + word) | 0; });
  }
  return stateBytes(state, true);
}

function sha1Digest(bytes) {
  const data = padded(bytes, 64, 8, false);
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let offset = 0; offset < data.length; offset += 64) {
    const w = new Uint32Array(80);
    w.set(blockWords(data, offset, false));
    for (let i = 16; i < 80; i++) w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = state;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      [a, b, c, d, e] = [(rotl32(a, 5) + f + e + k + w[i]) | 0, a, rotl32(b, 30), c, d];
    }
    [a, b, c, d, e].forEach((word, i) => { state[i] = (state[i] + word) | 0; });
  }
  return stateBytes(state, false);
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
  md5: { block: 64, digest: md5Digest },
  sha1: { block: 64, digest: sha1Digest },
  sha256: { block: 64, digest: sha256Digest },
  sha384: { block: 128, digest: (bytes) => sha512Digest(bytes, SHA384_H, 6) },
  sha512: { block: 128, digest: (bytes) => sha512Digest(bytes, SHA512_H, 8) },
};

/**
 * hmac(algorithm, key, message): the HMAC (a Uint8Array) of the bytes `message` under the bytes
 * `key`, for algorithm 'md5', 'sha1', 'sha256', 'sha384' or 'sha512'. Neither input is changed.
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

const hexOf = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const hmacBuiltin = (algorithm) => ([message, key], { name }) => {
  const messageText = operandOf(name, 1, message, 'string');
  const keyText = operandOf(name, 2, key, 'string');
  return hexOf(hmac(algorithm, utf8(keyText), utf8(messageText)));
};

function hexValue(byte) {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10;
  return byte >= 0x41 && byte <= 0x46 ? byte - 0x41 + 10 : -1;
}

// Go's %#U of a byte, as encoding/hex's InvalidByteError writes it: `U+0067 'g'`, quoted only
// when unicode.IsPrint holds (ASCII space, printable Latin-1 bar soft hyphen), quote/backslash escaped.
function goByte(byte) {
  const label = `U+${byte.toString(16).toUpperCase().padStart(4, '0')}`;
  const printable = (byte >= 0x20 && byte <= 0x7e) || (byte >= 0xa1 && byte !== 0xad);
  if (!printable) return label;
  const ch = byte === 0x27 ? "\\'" : byte === 0x5c ? '\\\\' : String.fromCharCode(byte);
  return `${label} '${ch}'`;
}

// Go's hex.DecodeString over UTF-8 bytes: an invalid byte in a pair, or as the lone final byte,
// beats the odd-length error.
function decodeHex(name, text) {
  const src = utf8(text);
  const out = new Uint8Array(Math.floor(src.length / 2));
  for (let i = 0; i + 1 < src.length; i += 2) {
    const hi = hexValue(src[i]);
    if (hi < 0) throw builtinError(name, `encoding/hex: invalid byte: ${goByte(src[i])}`);
    const lo = hexValue(src[i + 1]);
    if (lo < 0) throw builtinError(name, `encoding/hex: invalid byte: ${goByte(src[i + 1])}`);
    out[i / 2] = hi * 16 + lo;
  }
  if (src.length % 2 === 1) {
    const last = src[src.length - 1];
    if (hexValue(last) < 0) throw builtinError(name, `encoding/hex: invalid byte: ${goByte(last)}`);
    throw builtinError(name, 'encoding/hex: odd length hex string');
  }
  return out;
}

function hmacEqual([mac1, mac2], { name }) {
  const a = decodeHex(name, operandOf(name, 1, mac1, 'string'));
  const b = decodeHex(name, operandOf(name, 2, mac2, 'string'));
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

defineBuiltin('crypto.hmac.md5', { fn: hmacBuiltin('md5') });
defineBuiltin('crypto.hmac.sha1', { fn: hmacBuiltin('sha1') });
defineBuiltin('crypto.hmac.sha256', { fn: hmacBuiltin('sha256') });
defineBuiltin('crypto.hmac.sha512', { fn: hmacBuiltin('sha512') });
defineBuiltin('crypto.hmac.equal', { fn: hmacEqual });
