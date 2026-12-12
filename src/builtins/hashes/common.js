// L086-hashes: the shared pieces of the three plain-JavaScript digests (DESIGN.md "Leaves", L086-hashes):
// message padding, word loading and output, the rotate helpers, and the pad-then-process driver. MD5, SHA-1 and
// SHA-256 differ only in their compression function, which each keeps in its own file.

/** `x` rotated left by `c` bits, as a signed 32-bit word. */
export function rotl(x, c) {
  return (x << c) | (x >>> (32 - c));
}

/** `x` rotated right by `c` bits, as a signed 32-bit word. */
export function rotr(x, c) {
  return (x >>> c) | (x << (32 - c));
}

/**
 * `bytes` with a 0x80 byte, zero bytes and its 64-bit bit length appended, to a multiple of 64 bytes; the length is
 * big-endian when `bigEndian` and little-endian otherwise.
 */
export function padded(bytes, bigEndian) {
  const size = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(size);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const lo = (bytes.length << 3) >>> 0;
  const hi = Math.floor(bytes.length / 0x20000000);
  const len = bigEndian
    ? [(hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff,
      (lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff]
    : [lo & 0xff, (lo >>> 8) & 0xff, (lo >>> 16) & 0xff, (lo >>> 24) & 0xff,
      hi & 0xff, (hi >>> 8) & 0xff, (hi >>> 16) & 0xff, (hi >>> 24) & 0xff];
  for (let i = 0; i < 8; i++) buf[size - 8 + i] = len[i];
  return buf;
}

/** The 16 words of the 64-byte block at `off` of `buf`, big-endian when `bigEndian`. */
export function loadWords(buf, off, bigEndian) {
  const w = new Array(16);
  for (let i = 0; i < 16; i++) {
    const a = buf[off + i * 4];
    const b = buf[off + i * 4 + 1];
    const c = buf[off + i * 4 + 2];
    const d = buf[off + i * 4 + 3];
    w[i] = bigEndian ? (a << 24) | (b << 16) | (c << 8) | d : a | (b << 8) | (c << 16) | (d << 24);
  }
  return w;
}

/** `state` (32-bit words) as bytes, big-endian when `bigEndian`. */
export function wordsOut(state, bigEndian) {
  const out = new Uint8Array(state.length * 4);
  for (let i = 0; i < state.length; i++) {
    const w = state[i];
    if (bigEndian) {
      out[i * 4] = (w >>> 24) & 0xff;
      out[i * 4 + 1] = (w >>> 16) & 0xff;
      out[i * 4 + 2] = (w >>> 8) & 0xff;
      out[i * 4 + 3] = w & 0xff;
    } else {
      out[i * 4] = w & 0xff;
      out[i * 4 + 1] = (w >>> 8) & 0xff;
      out[i * 4 + 2] = (w >>> 16) & 0xff;
      out[i * 4 + 3] = (w >>> 24) & 0xff;
    }
  }
  return out;
}

/**
 * The digest of `bytes`: pad it, run `process(state, buf, off)` over each 64-byte block from `initial`, and emit the
 * state as bytes. `process` mutates `state` in place.
 */
export function runDigest(bytes, bigEndian, initial, process) {
  const state = [...initial];
  const buf = padded(bytes, bigEndian);
  for (let off = 0; off < buf.length; off += 64) process(state, buf, off);
  return wordsOut(state, bigEndian);
}

/** Fold `vars` back into `state`, word by word: `state[i] = (state[i] + vars[i]) | 0`. */
export function addState(state, vars) {
  for (let i = 0; i < vars.length; i++) state[i] = (state[i] + vars[i]) | 0;
}
