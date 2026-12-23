// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512, crypto.hmac.equal. Its row is in
// DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/crypto.go) answers crypto.hmac.<algorithm>(message, key) with the
// HMAC (RFC 2104) of the message string's bytes under the key string's bytes, in lowercase
// hex: Go's crypto/hmac over crypto/md5, crypto/sha1, crypto/sha256 and crypto/sha512. A
// string's bytes are its UTF-8 encoding, a lone surrogate encoding as U+FFFD as Go's encoding
// of a replacement rune does. crypto.hmac.equal(mac1, mac2) is Go's hmac.Equal over the two
// strings' bytes: true only when the byte lengths match and every byte matches. A non-string
// operand is the usual eval_type_error naming its position (the message is operand 1, the key
// operand 2).
//
// MD5, SHA-1 and SHA-256 come from L086-hashes' digest export. SHA-512 (and SHA-384, which
// L089-jwt-hs needs through the hmac export) is computed here from FIPS 180-4: 128-byte
// blocks, 64-bit words held in BigInts, the 0x80-and-zeros padding with the message's bit
// length in the final sixteen bytes, big-endian. Its round constants and initial states are
// derived from the primes as the standard defines them (fractional parts of cube roots and
// square roots, times 2^64) by exact integer roots, so no constant table is transcribed.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { digest } from './hashes.js';

const HEX = '0123456789abcdef';

function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    const extra = cp < 0x80 ? 0 : cp < 0x800 ? 1 : cp < 0x10000 ? 2 : 3;
    if (extra === 0) {
      bytes.push(cp);
    } else {
      bytes.push((0xf0 << (3 - extra)) & 0xff | (cp >> (6 * extra)));
      for (let i = extra - 1; i >= 0; i -= 1) bytes.push(0x80 | ((cp >> (6 * i)) & 0x3f));
    }
  }
  return Uint8Array.from(bytes);
}

// The first 80 primes, by trial division against the ones already found.
const PRIMES = [];
for (let n = 2; PRIMES.length < 80; n += 1) {
  if (PRIMES.every((p) => p * p > n || n % p !== 0)) PRIMES.push(n);
}

const MASK64 = (1n << 64n) - 1n;

// floor(sqrt(n)) and floor(cbrt(n)) for a positive BigInt, by Newton's method from a power of
// two above the root, with a final exact adjustment for the cube root.
function isqrt(n) {
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  let y = (x + n / x) >> 1n;
  while (y < x) {
    x = y;
    y = (x + n / x) >> 1n;
  }
  return x;
}

function icbrt(n) {
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 3));
  let y = (2n * x + n / (x * x)) / 3n;
  while (y < x) {
    x = y;
    y = (2n * x + n / (x * x)) / 3n;
  }
  while ((x + 1n) ** 3n <= n) x += 1n;
  while (x ** 3n > n) x -= 1n;
  return x;
}

// FIPS 180-4: K[t] is the fractional part of the cube root of the t-th prime, times 2^64;
// SHA-512's initial state likewise from the square roots of the first eight primes, SHA-384's
// from the ninth to sixteenth.
const SHA512_K = PRIMES.map((p) => icbrt(BigInt(p) << 192n) & MASK64);
const SHA512_IV = PRIMES.slice(0, 8).map((p) => isqrt(BigInt(p) << 128n) & MASK64);
const SHA384_IV = PRIMES.slice(8, 16).map((p) => isqrt(BigInt(p) << 128n) & MASK64);

const rotr64 = (x, s) => ((x >> BigInt(s)) | (x << BigInt(64 - s))) & MASK64;

// SHA-512's compression over `bytes`, answering the first `outLength` bytes of the state:
// 64 for SHA-512 itself, 48 for SHA-384 under its own initial state.
function sha512Family(bytes, iv, outLength) {
  const total = Math.ceil((bytes.length + 17) / 128) * 128;
  const msg = new Uint8Array(total);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  let bits = BigInt(bytes.length) * 8n;
  for (let i = 0; i < 16; i += 1) {
    msg[total - 1 - i] = Number(bits & 0xffn);
    bits >>= 8n;
  }
  const h = [...iv];
  const w = new Array(80);
  for (let block = 0; block < total; block += 128) {
    for (let i = 0; i < 16; i += 1) {
      let word = 0n;
      for (let j = 0; j < 8; j += 1) word = (word << 8n) | BigInt(msg[block + 8 * i + j]);
      w[i] = word;
    }
    for (let i = 16; i < 80; i += 1) {
      const s0 = rotr64(w[i - 15], 1) ^ rotr64(w[i - 15], 8) ^ (w[i - 15] >> 7n);
      const s1 = rotr64(w[i - 2], 19) ^ rotr64(w[i - 2], 61) ^ (w[i - 2] >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & MASK64;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 80; i += 1) {
      const sum1 = rotr64(e, 14) ^ rotr64(e, 18) ^ rotr64(e, 41);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + sum1 + ch + SHA512_K[i] + w[i]) & MASK64;
      const sum0 = rotr64(a, 28) ^ rotr64(a, 34) ^ rotr64(a, 39);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (sum0 + maj) & MASK64;
      [a, b, c, d, e, f, g, hh] = [(t1 + t2) & MASK64, a, b, c, (d + t1) & MASK64, e, f, g];
    }
    for (let i = 0; i < 8; i += 1) h[i] = (h[i] + [a, b, c, d, e, f, g, hh][i]) & MASK64;
  }
  const out = new Uint8Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    out[i] = Number((h[i >> 3] >> BigInt(56 - 8 * (i & 7))) & 0xffn);
  }
  return out;
}

// Each algorithm's HMAC block size (RFC 2104): the digest's block, 64 bytes for MD5, SHA-1
// and SHA-256, 128 for the SHA-512 family.
const BLOCKS = { md5: 64, sha1: 64, sha256: 64, sha384: 128, sha512: 128 };

function hashOf(algorithm, bytes) {
  if (algorithm === 'sha512') return sha512Family(bytes, SHA512_IV, 64);
  if (algorithm === 'sha384') return sha512Family(bytes, SHA384_IV, 48);
  return digest(algorithm, bytes);
}

// hmac(algorithm, key, message): the HMAC (a Uint8Array) of the bytes `message` under `key`,
// for the leaves below (L089-jwt-hs). `algorithm` is 'md5', 'sha1', 'sha256', 'sha384' or
// 'sha512'; key and message are Uint8Arrays or arrays of byte values. A key longer than the
// algorithm's block is hashed first, then zero-padded to the block (RFC 2104).
export function hmac(algorithm, key, message) {
  if (!Object.hasOwn(BLOCKS, algorithm)) {
    throw new InternalError(`hmac: unknown algorithm ${algorithm}`);
  }
  const block = BLOCKS[algorithm];
  let keyBytes = Uint8Array.from(key);
  if (keyBytes.length > block) keyBytes = hashOf(algorithm, keyBytes);
  const inner = new Uint8Array(block);
  const outer = new Uint8Array(block);
  for (let i = 0; i < block; i += 1) {
    const k = i < keyBytes.length ? keyBytes[i] : 0;
    inner[i] = k ^ 0x36;
    outer[i] = k ^ 0x5c;
  }
  const messageBytes = Uint8Array.from(message);
  const innerHash = hashOf(algorithm, Uint8Array.from([...inner, ...messageBytes]));
  return hashOf(algorithm, Uint8Array.from([...outer, ...innerHash]));
}

function hexOf(bytes) {
  let out = '';
  for (const b of bytes) out += HEX[b >> 4] + HEX[b & 15];
  return out;
}

for (const algorithm of ['md5', 'sha1', 'sha256', 'sha512']) {
  const name = `crypto.hmac.${algorithm}`;
  defineBuiltin(name, {
    fn: (args) => {
      const message = operandOf(name, 1, args[0], 'string');
      const key = operandOf(name, 2, args[1], 'string');
      return hexOf(hmac(algorithm, utf8Bytes(key), utf8Bytes(message)));
    },
  });
}

defineBuiltin('crypto.hmac.equal', {
  fn: (args) => {
    const a = utf8Bytes(operandOf('crypto.hmac.equal', 1, args[0], 'string'));
    const b = utf8Bytes(operandOf('crypto.hmac.equal', 2, args[1], 'string'));
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
    return diff === 0;
  },
});
