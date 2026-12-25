// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512, crypto.hmac.equal, and the shared `hmac` export.
//
// OPA (v1/topdown/crypto.go builtinCryptoHmacMd5, builtinCryptoHmacSha1, builtinCryptoHmacSha256,
// builtinCryptoHmacSha512, builtinCryptoHmacEqual) validates operand 1 (message x or mac1) then operand 2
// (key or mac2) as strings (`builtins.StringOperand`), computes RFC 2104 HMAC over their UTF-8 bytes
// (`[]byte(x)` and `[]byte(key)`), formats the MAC as lowercase hex (`hex.EncodeToString`), and compares
// MAC strings via Go's `crypto/hmac.Equal([]byte(mac1), []byte(mac2))`.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { digest } from './hashes.js';
import { sha384, sha512 } from './hmac/sha512.js';

const SPEC = new Map([
  ['md5', { blockSize: 64, hash: (b) => digest('md5', b) }],
  ['sha1', { blockSize: 64, hash: (b) => digest('sha1', b) }],
  ['sha256', { blockSize: 64, hash: (b) => digest('sha256', b) }],
  ['sha384', { blockSize: 128, hash: sha384 }],
  ['sha512', { blockSize: 128, hash: sha512 }],
]);

const BUILTIN_ALGORITHMS = ['md5', 'sha1', 'sha256', 'sha512'];
const HEX = '0123456789abcdef';

/** Reads one Unicode scalar value starting at UTF-16 index `i`; lone surrogates become U+FFFD. */
function readScalar(str, i) {
  const hi = str.charCodeAt(i);
  if (hi < 0xd800 || hi > 0xdfff) return [hi, i];
  if (hi <= 0xdbff && i + 1 < str.length) {
    const lo = str.charCodeAt(i + 1);
    if (lo >= 0xdc00 && lo <= 0xdfff) {
      return [0x10000 + ((hi - 0xd800) << 10) + (lo - 0xdc00), i + 1];
    }
  }
  return [0xfffd, i];
}

/** UTF-8 bytes of `str`, matching Go's `[]byte(str)`. */
function encodeUtf8(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const [cp, next] = readScalar(str, i);
    i = next;
    if (cp < 0x80) {
      bytes.push(cp);
      continue;
    }
    const extra = cp < 0x800 ? 1 : cp < 0x10000 ? 2 : 3;
    const lead = (0xfc << (5 - extra)) & 0xff;
    bytes.push(lead | (cp >> (6 * extra)));
    for (let shift = 6 * (extra - 1); shift >= 0; shift -= 6) {
      bytes.push(0x80 | ((cp >> shift) & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (typeof value === 'string') return encodeUtf8(value);
  return Uint8Array.from(value);
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out += HEX[b >> 4] + HEX[b & 0x0f];
  }
  return out;
}

/** Constant-time byte slice equality, matching Go's `crypto/hmac.Equal`. */
function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * hmac(algorithm, key, message): the RFC 2104 HMAC (a Uint8Array) of `message` under `key` for
 * `md5`, `sha1`, `sha256`, `sha384`, or `sha512`. `key` and `message` may be Uint8Arrays, arrays
 * of byte values, or strings (encoded as UTF-8). Unknown algorithms throw InternalError.
 */
export function hmac(algorithm, key, message) {
  const entry = SPEC.get(algorithm);
  if (entry === undefined) throw new InternalError(`hmac: no algorithm ${String(algorithm)}`);
  const { blockSize, hash } = entry;
  const rawKey = toBytes(key);
  const msgBytes = toBytes(message);
  const keyBytes = rawKey.length > blockSize ? hash(rawKey) : rawKey;
  const keyBlock = new Uint8Array(blockSize);
  keyBlock.set(keyBytes);

  const inner = new Uint8Array(blockSize + msgBytes.length);
  for (let i = 0; i < blockSize; i++) inner[i] = keyBlock[i] ^ 0x36;
  inner.set(msgBytes, blockSize);
  const innerDigest = hash(inner);

  const outer = new Uint8Array(blockSize + innerDigest.length);
  for (let i = 0; i < blockSize; i++) outer[i] = keyBlock[i] ^ 0x5c;
  outer.set(innerDigest, blockSize);
  return hash(outer);
}

for (const algorithm of BUILTIN_ALGORITHMS) {
  const name = `crypto.hmac.${algorithm}`;
  defineBuiltin(name, {
    fn([x, key]) {
      const msg = operandOf(name, 1, x, 'string');
      const secret = operandOf(name, 2, key, 'string');
      return bytesToHex(hmac(algorithm, encodeUtf8(secret), encodeUtf8(msg)));
    },
  });
}

defineBuiltin('crypto.hmac.equal', {
  fn([mac1, mac2]) {
    const a = encodeUtf8(operandOf('crypto.hmac.equal', 1, mac1, 'string'));
    const b = encodeUtf8(operandOf('crypto.hmac.equal', 2, mac2, 'string'));
    return constantTimeEqual(a, b);
  },
});
