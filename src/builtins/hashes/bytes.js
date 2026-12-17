// L086-hashes: UTF-8 bytes of a Rego string, digest hex and byte utilities, shared padding, and
// 32-bit word reads and writes for the hash functions.
export function utf8Bytes(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    let cp = text.codePointAt(i);
    const width = cp > 0xffff ? 2 : 1;
    i += width;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return Uint8Array.of(...out);
}

export function toHex(bytes) {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

export function toBytes(value) {
  return value instanceof Uint8Array ? value : Uint8Array.of(...value);
}

export const rotl32 = (x, s) => ((x << s) | (x >>> (32 - s))) >>> 0;

/** The message padded with 0x80, zeros and its bit length (big- or little-endian) to 64 bytes. */
export function padMessage(bytes, bigEndianLength) {
  const len = bytes.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const out = new Uint8Array(total);
  out.set(bytes);
  out[len] = 0x80;
  const bits = BigInt(len) * 8n;
  for (let i = 0; i < 8; i += 1) {
    const at = bigEndianLength ? total - 1 - i : total - 8 + i;
    out[at] = Number((bits >> BigInt(8 * i)) & 0xffn);
  }
  return out;
}

export function bigEndianWords(bytes, off, count) {
  const words = [];
  for (let i = 0; i < count; i += 1) {
    const p = off + i * 4;
    words.push(((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0);
  }
  return words;
}

export function littleEndianWords(bytes, off, count) {
  const words = [];
  for (let i = 0; i < count; i += 1) {
    const p = off + i * 4;
    words.push((bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0);
  }
  return words;
}

export function addState(state, add) {
  for (let i = 0; i < add.length; i += 1) state[i] = (state[i] + add[i]) >>> 0;
}

export function wordsToBytes(state, bigEndian) {
  const out = new Uint8Array(state.length * 4);
  for (let i = 0; i < state.length; i += 1) {
    const w = state[i];
    const p = i * 4;
    if (bigEndian) {
      out[p] = (w >>> 24) & 0xff;
      out[p + 1] = (w >>> 16) & 0xff;
      out[p + 2] = (w >>> 8) & 0xff;
      out[p + 3] = w & 0xff;
    } else {
      out[p] = w & 0xff;
      out[p + 1] = (w >>> 8) & 0xff;
      out[p + 2] = (w >>> 16) & 0xff;
      out[p + 3] = (w >>> 24) & 0xff;
    }
  }
  return out;
}
