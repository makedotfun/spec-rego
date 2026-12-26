// Go's encoding/base64 over bytes: encoding with or without padding, and decoding quantum by quantum (newlines
// skipped) with Go's CorruptInputError offsets: `illegal base64 data at input byte <n>`.

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const STD = `${LETTERS}+/`;
export const URL = `${LETTERS}-_`;
const PAD = 61;

/** The base64 text of `bytes` in `alphabet`, padded with `=` when `pad`. */
export function encode(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = Math.min(4, Math.ceil(((bytes.length - i) * 8) / 6));
    for (let j = 0; j < chars; j++) out += alphabet[(n >> (18 - 6 * j)) & 63];
    if (pad) out += '='.repeat(4 - chars);
  }
  return out;
}

class Corrupt extends Error {
  constructor(at) {
    super(`illegal base64 data at input byte ${at}`);
    this.at = at;
  }
}

const isNewline = (c) => c === 10 || c === 13;

function skipNewlines(src, si) {
  while (si < src.length && isNewline(src[si])) si++;
  return si;
}

// Go's `=` handling inside a quantum, after `j` symbols: the index after the padding.
function padding(src, si, j) {
  if (j < 2) throw new Corrupt(si - 1);
  if (j === 2) {
    si = skipNewlines(src, si);
    if (si === src.length) throw new Corrupt(src.length);
    if (src[si] !== PAD) throw new Corrupt(si - 1);
    si++;
  }
  return si;
}

// One quantum from `si`: [next si, the symbols read, whether padding ended the text].
function quantum(src, si, map) {
  const symbols = [];
  while (symbols.length < 4) {
    if (si === src.length) {
      if (symbols.length === 0) return [si, symbols, false];
      throw new Corrupt(si - symbols.length);
    }
    const c = src[si++];
    const v = map.get(c);
    if (v !== undefined) symbols.push(v);
    else if (isNewline(c)) continue;
    else if (c !== PAD) throw new Corrupt(si - 1);
    else {
      si = skipNewlines(src, padding(src, si, symbols.length));
      if (si < src.length) throw new Corrupt(si);
      return [si, symbols, true];
    }
  }
  return [si, symbols, false];
}

/** The bytes of the base64 text `src` (its bytes) in `alphabet`, or a thrown Error with Go's message. */
export function decode(src, alphabet) {
  const map = new Map([...alphabet].map((c, i) => [c.charCodeAt(0), i]));
  const out = [];
  for (let si = 0; si < src.length; ) {
    const [next, symbols, done] = quantum(src, si, map);
    si = next;
    const n = symbols.reduce((acc, v, i) => acc | (v << (18 - 6 * i)), 0);
    for (let k = 0; k < symbols.length - 1; k++) out.push((n >> (16 - 8 * k)) & 255);
    if (done) break;
  }
  return out;
}
