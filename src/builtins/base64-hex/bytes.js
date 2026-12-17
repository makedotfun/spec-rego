// L070-base64-hex: UTF-8 bytes of a string, base64 decoding as Go's encoding/base64.Decode
// (decodeQuantum: newlines skipped, padding checked, byte offsets in errors), and printing a
// decoded byte string as a JS string, each invalid byte becoming U+FFFD as JSON writing does.

export function encodeUtf8(str) {
  const out = [];
  for (const ch of str) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (cp > 0xffff) {
      out.push(0xf0 + (cp >> 18), 0x80 + ((cp >> 12) & 0x3f), 0x80 + ((cp >> 6) & 0x3f), 0x80 + (cp & 0x3f));
    } else if (cp >= 0x800) {
      out.push(0xe0 + (cp >> 12), 0x80 + ((cp >> 6) & 0x3f), 0x80 + (cp & 0x3f));
    } else if (cp >= 0x80) {
      out.push(0xc0 + (cp >> 6), 0x80 + (cp & 0x3f));
    } else {
      out.push(cp);
    }
  }
  return out;
}

export function decodeUtf8(bytes) {
  let out = '';
  let at = 0;
  while (at < bytes.length) {
    const b0 = bytes[at];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      at += 1;
      continue;
    }
    let need;
    let lo = 0x80;
    let hi = 0xbf;
    let cp;
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      need = 1;
      cp = b0 & 0x1f;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      need = 2;
      cp = b0 & 0x0f;
      if (b0 === 0xe0) lo = 0xa0;
      if (b0 === 0xed) hi = 0x9f;
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      need = 3;
      cp = b0 & 0x07;
      if (b0 === 0xf0) lo = 0x90;
      if (b0 === 0xf4) hi = 0x8f;
    } else {
      out += '\ufffd';
      at += 1;
      continue;
    }
    let ok = at + need < bytes.length;
    for (let i = 1; ok && i <= need; i += 1) {
      const b = bytes[at + i];
      const min = i === 1 ? lo : 0x80;
      const max = i === 1 ? hi : 0xbf;
      if (b < min || b > max) ok = false;
      else cp = (cp << 6) | (b & 0x3f);
    }
    if (!ok) {
      out += '\ufffd';
      at += 1;
      continue;
    }
    out += String.fromCodePoint(cp);
    at += need + 1;
  }
  return out;
}

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const maps = new Map();
function decodeMap(alphabet) {
  let map = maps.get(alphabet);
  if (map === undefined) {
    map = new Int16Array(256).fill(-1);
    for (let i = 0; i < alphabet.length; i += 1) map[alphabet.charCodeAt(i)] = i;
    maps.set(alphabet, map);
  }
  return map;
}

function skipNewlines(bytes, si) {
  while (si < bytes.length && (bytes[si] === 10 || bytes[si] === 13)) si += 1;
  return si;
}

// Go's decodeQuantum for one quantum at bytes[si]: { done } at input end, { error }, or the
// decoded digits and where input stands after it (with a trailing garbage error index).
function nextQuantum(bytes, start, map) {
  const dbuf = [0, 0, 0, 0];
  let si = start;
  for (let j = 0; j < 4; j += 1) {
    if (si === bytes.length) {
      if (j === 0) return { done: true };
      return { error: si - j };
    }
    const inp = bytes[si];
    si += 1;
    const v = map[inp];
    if (v >= 0) {
      dbuf[j] = v;
      continue;
    }
    if (inp === 10 || inp === 13) {
      j -= 1;
      continue;
    }
    if (inp !== 61 || j === 0 || j === 1) return { error: si - 1 };
    if (j === 2) {
      si = skipNewlines(bytes, si);
      if (si === bytes.length) return { error: bytes.length };
      if (bytes[si] !== 61) return { error: si - 1 };
      si += 1;
    }
    si = skipNewlines(bytes, si);
    return { dbuf, dlen: j, si, error: si < bytes.length ? si : undefined };
  }
  return { dbuf, dlen: 4, si, error: undefined };
}

/**
 * Go base64 Decode over UTF-8 bytes: { bytes } or { error: byteIndex } for CorruptInputError.
 * `alphabet` STD or URL, padding is '='.
 */
export function decodeBase64(bytes, alphabet) {
  const map = decodeMap(alphabet);
  const out = [];
  let si = 0;
  while (si < bytes.length) {
    const q = nextQuantum(bytes, si, map);
    if (q.done) break;
    if (q.dbuf === undefined) return { error: q.error };
    si = q.si;
    const val = (q.dbuf[0] << 18) | (q.dbuf[1] << 12) | (q.dbuf[2] << 6) | q.dbuf[3];
    if (q.dlen >= 2) out.push((val >> 16) & 0xff);
    if (q.dlen >= 3) out.push((val >> 8) & 0xff);
    if (q.dlen >= 4) out.push(val & 0xff);
    if (q.error !== undefined) return { error: q.error };
  }
  return { bytes: out };
}

export function encodeBase64(bytes, alphabet, padded) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += alphabet[(n >> 6) & 63];
    else if (padded) out += '=';
    if (i + 2 < bytes.length) out += alphabet[n & 63];
    else if (padded) out += '=';
  }
  return out;
}

export const STD_ALPHABET = STD;
export const URL_ALPHABET = URL;

/** goBase64UrlBytes: a base64url text, padded or not, as bytes; null on an illegal string. */
export function base64UrlBytes(text) {
  const bytes = encodeUtf8(text);
  let s = bytes;
  if (s[s.length - 1] !== 61) {
    const mod = s.length % 4;
    if (mod === 2) s = [...s, 61, 61];
    else if (mod === 3) s = [...s, 61];
    else if (mod !== 0) return null;
  }
  const r = decodeBase64(s, URL);
  return r.error >= 0 ? null : r.bytes;
}
