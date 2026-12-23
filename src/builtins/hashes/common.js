// Shared byte helpers for L086-hashes: UTF-8 encoding of a Rego string (lone surrogates become
// U+FFFD, as Go's JSON decoding and range loops produce) and Merkle-Damgard padding.

export const rotl = (x, n) => (x << n) | (x >>> (32 - n));
export const rotr = (x, n) => (x >>> n) | (x << (32 - n));

export function utf8(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return Uint8Array.from(out);
}

// Padded message: 0x80, zeros, then the 64-bit bit length (little-endian for MD5, big for SHA).
export function pad(bytes, littleEndian) {
  const len = bytes.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const out = new Uint8Array(total);
  out.set(bytes);
  out[len] = 0x80;
  const lo = (len << 3) >>> 0;
  const hi = Math.floor(len / 0x20000000) >>> 0;
  const view = new DataView(out.buffer);
  if (littleEndian) {
    view.setUint32(total - 8, lo, true);
    view.setUint32(total - 4, hi, true);
  } else {
    view.setUint32(total - 8, hi, false);
    view.setUint32(total - 4, lo, false);
  }
  return out;
}

function words(block, offset, shifts) {
  const w = new Int32Array(16);
  for (let i = 0; i < 16; i += 1) {
    const j = offset + i * 4;
    w[i] = shifts.reduce((acc, s, k) => acc | (block[j + k] << s), 0);
  }
  return w;
}

export const wordsBE = (block, offset) => words(block, offset, [24, 16, 8, 0]);
export const wordsLE = (block, offset) => words(block, offset, [0, 8, 16, 24]);

export function stateBytes(state, littleEndian) {
  const out = new Uint8Array(state.length * 4);
  const view = new DataView(out.buffer);
  state.forEach((v, i) => view.setUint32(i * 4, v >>> 0, littleEndian));
  return out;
}

export const hexOf = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
