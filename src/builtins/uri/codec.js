// L072-uri: Go net/url escaping modes used by Parse: path escaping (for RawPath's default
// encoding check) and unescaping for path, fragment, userinfo, host and IPv6 zone.
import { decodeBytes, encodeBytes, quoteSlice } from './bytes.js';

const ALNUM = [...range(48, 57), ...range(65, 90), ...range(97, 122)];

function range(a, b) {
  const out = [];
  for (let i = a; i <= b; i += 1) out.push(i);
  return out;
}

const PATH_SAFE = new Set([36, 38, 43, 44, 45, 46, 47, 58, 59, 61, 64, 95, 126, ...ALNUM]);
const HOST_SAFE = new Set([33, 34, 36, 38, 39, 40, 41, 42, 43, 44, 45, 46, 58, 59, 60, 61, 62, 91, 93, 95, 126, ...ALNUM]);
const ZONE_SAFE = new Set([33, 34, 36, 38, 39, 40, 41, 42, 43, 44, 45, 46, 58, 59, 60, 61, 62, 91, 93, 95, 126, ...ALNUM]);
const UPPER = '0123456789ABCDEF';

const isHex = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const hexVal = (c) => (c <= 57 ? c - 48 : (c | 32) - 87);
const escapeText = (i, bytes) => `invalid URL escape ${quoteSlice(bytes.slice(i, i + 3))}`;

function percentCheck(bytes, i, mode) {
  if (i + 2 >= bytes.length || !isHex(bytes[i + 1]) || !isHex(bytes[i + 2])) return escapeText(i, bytes);
  if (mode === 'host' && hexVal(bytes[i + 1]) < 8 && (bytes[i + 1] !== 50 || bytes[i + 2] !== 53)) {
    return escapeText(i, bytes);
  }
  if (mode === 'zone') {
    const v = (hexVal(bytes[i + 1]) << 4) | hexVal(bytes[i + 2]);
    if (v !== 37 && v !== 32 && (v >= 128 || !HOST_SAFE.has(v))) return escapeText(i, bytes);
  }
  return null;
}

function literalOk(c, mode) {
  if (mode === 'host') return HOST_SAFE.has(c);
  if (mode === 'zone') return ZONE_SAFE.has(c);
  return true;
}

export function unescapeText(text, mode) {
  const bytes = encodeBytes(text);
  const checked = mode === 'host' || mode === 'zone';
  let i = 0;
  while (i < bytes.length) {
    if (bytes[i] === 37) {
      const err = percentCheck(bytes, i, mode);
      if (err !== null) return { error: err };
      i += 3;
      continue;
    }
    if (checked && bytes[i] < 128 && !literalOk(bytes[i], mode)) {
      return { error: `invalid character ${quoteSlice([bytes[i]])} in host name` };
    }
    i += 1;
  }
  const out = [];
  let j = 0;
  while (j < bytes.length) {
    if (bytes[j] === 37) {
      out.push((hexVal(bytes[j + 1]) << 4) | hexVal(bytes[j + 2]));
      j += 3;
    } else {
      out.push(bytes[j]);
      j += 1;
    }
  }
  return { value: decodeBytes(out) };
}

export function escapePath(text) {
  let out = '';
  for (const c of encodeBytes(text)) {
    out += c < 128 && PATH_SAFE.has(c) ? String.fromCharCode(c) : `%${UPPER[c >> 4]}${UPPER[c & 15]}`;
  }
  return out;
}
