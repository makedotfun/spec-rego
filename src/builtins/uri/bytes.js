// L072-uri: UTF-8 byte conversions and Go strconv.Quote over a byte slice for net/url errors.

const SHORT_MAP = new Map([[7, '\\a'], [8, '\\b'], [9, '\\t'], [10, '\\n'], [11, '\\v'], [12, '\\f'], [13, '\\r'], [34, '\\"'], [92, '\\\\']]);
const IS_PRINT = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;

export function encodeBytes(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    let cp = text.codePointAt(i);
    if (cp > 0xffff) i += 1;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp >= 0x80) {
      const size = cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      out.push([0, 0xc0, 0xe0, 0xf0][size - 1] | (cp >> (6 * (size - 1))));
      for (let k = size - 2; k >= 0; k -= 1) out.push(0x80 | ((cp >> (6 * k)) & 63));
    } else out.push(cp);
  }
  return out;
}

function nextRun(bytes, at) {
  const b = bytes[at];
  if (b < 0x80) return { cp: b, len: 1 };
  if (b < 0xc2 || b > 0xf4) return null;
  const size = b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4;
  let cp = b & ((1 << (7 - size)) - 1);
  let min = 0x80;
  let max = 0xbf;
  if (b === 0xe0) min = 0xa0;
  else if (b === 0xed) max = 0x9f;
  else if (b === 0xf0) min = 0x90;
  else if (b === 0xf4) max = 0x8f;
  if (at + size - 1 >= bytes.length) return null;
  for (let k = 1; k < size; k += 1) {
    const x = bytes[at + k];
    const lo = k === 1 ? min : 0x80;
    const hi = k === 1 ? max : 0xbf;
    if (x < lo || x > hi) return null;
    cp = (cp << 6) | (x & 63);
  }
  return { cp, len: size };
}

export function decodeBytes(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const r = nextRun(bytes, i);
    if (r === null) {
      out += '\ufffd';
      i += 1;
    } else {
      out += String.fromCodePoint(r.cp);
      i += r.len;
    }
  }
  return out;
}

const hex2 = (n) => n.toString(16).padStart(2, '0');

function quotedRune(cp) {
  const named = SHORT_MAP.get(cp);
  if (named !== undefined) return named;
  if (cp >= 32 && cp < 127) return String.fromCharCode(cp);
  if (cp < 128) return `\\x${hex2(cp)}`;
  if (IS_PRINT.test(String.fromCodePoint(cp))) return String.fromCodePoint(cp);
  return cp <= 0xffff ? `\\u${cp.toString(16).padStart(4, '0')}` : `\\U${cp.toString(16).padStart(8, '0')}`;
}

export function quoteSlice(bytes) {
  let out = '"';
  let i = 0;
  while (i < bytes.length) {
    const r = nextRun(bytes, i);
    if (r === null) {
      out += `\\x${hex2(bytes[i])}`;
      i += 1;
    } else {
      out += quotedRune(r.cp);
      i += r.len;
    }
  }
  return `${out}"`;
}
