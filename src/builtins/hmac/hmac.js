// L087-hmac: HMAC (RFC 2104) over md5, sha1, sha256, sha384 and sha512, using the digests of
// L086-hashes (digest) for md5/sha1/sha256 and parse-free local SHA-512/384.
import { digest } from '../hashes.js';
import { sha384, sha512 } from './sha512.js';

const ALGOS = new Map([
  ['md5', { block: 64, hash: (b) => digest('md5', b) }],
  ['sha1', { block: 64, hash: (b) => digest('sha1', b) }],
  ['sha256', { block: 64, hash: (b) => digest('sha256', b) }],
  ['sha384', { block: 128, hash: sha384 }],
  ['sha512', { block: 128, hash: sha512 }],
]);

function bytes(value) {
  return value instanceof Uint8Array ? value : Uint8Array.of(...value);
}

/** hmac(algorithm, key, message): the HMAC (a Uint8Array) of `message` under `key`. */
export function hmac(algorithm, key, message) {
  const spec = ALGOS.get(algorithm);
  if (spec === undefined) throw new Error(`hmac: unknown algorithm ${algorithm}`);
  const msg = bytes(message);
  let k = bytes(key);
  if (k.length > spec.block) k = spec.hash(k);
  const ipad = new Uint8Array(spec.block);
  const opad = new Uint8Array(spec.block);
  for (let i = 0; i < spec.block; i += 1) {
    const b = i < k.length ? k[i] : 0;
    ipad[i] = b ^ 0x36;
    opad[i] = b ^ 0x5c;
  }
  const innerIn = new Uint8Array(spec.block + msg.length);
  innerIn.set(ipad);
  innerIn.set(msg, spec.block);
  const inner = spec.hash(innerIn);
  const outerIn = new Uint8Array(spec.block + inner.length);
  outerIn.set(opad);
  outerIn.set(inner, spec.block);
  return spec.hash(outerIn);
}

export function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let same = 0;
  for (let i = 0; i < a.length; i += 1) same |= a[i] ^ b[i];
  return same === 0;
}
