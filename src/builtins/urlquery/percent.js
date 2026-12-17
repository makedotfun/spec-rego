// L071-urlquery: Go net/url query escaping and unescaping over the UTF-8 bytes of a string,
// with Go's EscapeError text (invalid URL escape "...") and strconv.Quote quoting of bytes.

const HEX = '0123456789ABCDEF';
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const SHORT = new Map([[7, '\\a'], [8, '\\b'], [9, '\\t'], [10, '\\n'], [11, '\\v'], [12, '\\f'], [13, '\\r'], [34, '\\"'], [92, '\\\\']]);

export function utf8Bytes(text) {
  const bytes = [];
  let at = 0;
  while (at < text.length) {
    const raw = text.codePointAt(at);
    const cp = raw >= 0xd800 && raw <= 0xdfff ? 0xfffd : raw;
    at += raw > 0xffff ? 2 : 1;
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    } else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    }
  }
  return bytes;
}

// One UTF-8 rune at bytes[i] as { cp, len }, or null when invalid (an invalid byte consumes one).
function decodeOne(bytes, i) {
  const b = bytes[i];
  if (b < 0x80) return { cp: b, len: 1 };
  let n;
  let cp;
  let lo = 0x80;
  let hi = 0xbf;
  if (b >= 0xc2 && b <= 0xdf) {
    n = 1;
    cp = b & 31;
  } else if (b >= 0xe0 && b <= 0xef) {
    n = 2;
    cp = b & 15;
    if (b === 0xe0) lo = 0xa0;
    if (b === 0xed) hi = 0x9f;
  } else if (b >= 0xf0 && b <= 0xf4) {
    n = 3;
    cp = b & 7;
    if (b === 0xf0) lo = 0x90;
    if (b === 0xf4) hi = 0x8f;
  } else {
    return null;
  }
  if (i + n >= bytes.length) return null;
  for (let k = 1; k <= n; k += 1) {
    const c = bytes[i + k];
    if (c < (k === 1 ? lo : 0x80) || c > (k === 1 ? hi : 0xbf)) return null;
    cp = (cp << 6) | (c & 63);
  }
  return { cp, len: n + 1 };
}

export function utf8Text(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const r = decodeOne(bytes, i);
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

// strconv.Quote over the bytes of a Go string slice.
export function quoteBytes(bytes) {
  let out = '"';
  for (let i = 0; i < bytes.length; ) {
    const r = decodeOne(bytes, i);
    if (r === null) {
      out += `\\x${bytes[i].toString(16).padStart(2, '0')}`;
      i += 1;
      continue;
    }
    i += r.len;
    const cp = r.cp;
    if (cp < 0x80 && SHORT.has(cp)) out += SHORT.get(cp);
    else if (cp === 0x20 || (cp > 0x20 && cp < 0x7f)) out += String.fromCharCode(cp);
    else if (cp < 0x20 || cp === 0x7f) out += `\\x${cp.toString(16).padStart(2, '0')}`;
    else if (cp < 0x80 || PRINTABLE.test(String.fromCodePoint(cp))) out += String.fromCodePoint(cp);
    else if (cp <= 0xffff) out += `\\u${cp.toString(16).padStart(4, '0')}`;
    else out += `\\U${cp.toString(16).padStart(8, '0')}`;
  }
  return `${out}"`;
}

const isHex = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const unhex = (c) => (c <= 57 ? c - 48 : (c | 32) - 87);
const isSafe = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 45 || c === 46 || c === 95 || c === 126;

export function queryEscape(text) {
  let out = '';
  for (const c of utf8Bytes(text)) {
    if (isSafe(c)) out += String.fromCharCode(c);
    else if (c === 32) out += '+';
    else out += `%${HEX[c >> 4]}${HEX[c & 15]}`;
  }
  return out;
}

/** queryUnescape(t): { value } or { error } in Go's QueryUnescape words. */
export function queryUnescape(text) {
  const bytes = utf8Bytes(text);
  for (let i = 0; i < bytes.length; ) {
    if (bytes[i] !== 37) {
      i += 1;
      continue;
    }
    if (i + 2 >= bytes.length || !isHex(bytes[i + 1]) || !isHex(bytes[i + 2])) {
      return { error: `invalid URL escape ${quoteBytes(bytes.slice(i, i + 3))}` };
    }
    i += 3;
  }
  const out = [];
  for (let i = 0; i < bytes.length; ) {
    const c = bytes[i];
    if (c === 37) {
      out.push((unhex(bytes[i + 1]) << 4) | unhex(bytes[i + 2]));
      i += 3;
    } else if (c === 43) {
      out.push(32);
      i += 1;
    } else {
      out.push(c);
      i += 1;
    }
  }
  return { value: utf8Text(out) };
}
