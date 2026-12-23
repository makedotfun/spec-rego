// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (DESIGN.md "Leaves"), Go's
// net/url QueryEscape/QueryUnescape and url.Values encoding as OPA's topdown url builtins use them:
// unreserved bytes [A-Za-z0-9-_.~] pass through, a space becomes '+', every other UTF-8 byte is %XX
// with uppercase hex. Decoding reverses that ('+' is a space) and refuses a bad escape. encode_object
// writes key=value pairs joined by '&' in key order, repeating the key for array/set values;
// decode_object parses that form back into an object of arrays, a bare key taking the empty string.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compareStrings, isArray, isSet, isString, objectOf } from '../core/value.js';

const HEX = '0123456789ABCDEF';

function utf8Bytes(str) {
  const bytes = [];
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

function utf8String(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    let cp = -1;
    let len = 0;
    if (b < 0x80) { cp = b; len = 1; }
    else if ((b & 0xe0) === 0xc0) { cp = b & 0x1f; len = 2; }
    else if ((b & 0xf0) === 0xe0) { cp = b & 0x0f; len = 3; }
    else if ((b & 0xf8) === 0xf0) { cp = b & 0x07; len = 4; }
    if (len > 1) {
      if (i + len > bytes.length) cp = -1;
      else {
        for (let j = 1; j < len; j++) {
          if ((bytes[i + j] & 0xc0) !== 0x80) { cp = -1; break; }
          cp = (cp << 6) | (bytes[i + j] & 0x3f);
        }
      }
    }
    if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += '�';
      i += 1;
    } else {
      out += String.fromCodePoint(cp);
      i += len;
    }
  }
  return out;
}

const unreserved = (b) =>
  (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || (b >= 0x30 && b <= 0x39) ||
  b === 0x2d || b === 0x5f || b === 0x2e || b === 0x7e;

function queryEscape(str) {
  let out = '';
  for (const b of utf8Bytes(str)) {
    if (unreserved(b)) out += String.fromCharCode(b);
    else if (b === 0x20) out += '+';
    else out += `%${HEX[b >> 4]}${HEX[b & 0x0f]}`;
  }
  return out;
}

function hexVal(ch) {
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 0x30;
  if (ch >= 'a' && ch <= 'f') return ch.charCodeAt(0) - 0x57;
  if (ch >= 'A' && ch <= 'F') return ch.charCodeAt(0) - 0x37;
  return -1;
}

function queryUnescape(name, str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '+') bytes.push(0x20);
    else if (ch === '%') {
      const hi = i + 1 < str.length ? hexVal(str[i + 1]) : -1;
      const lo = i + 2 < str.length ? hexVal(str[i + 2]) : -1;
      if (hi < 0 || lo < 0) throw builtinError(name, `invalid URL escape "${str.slice(i, i + 3)}"`);
      bytes.push((hi << 4) | lo);
      i += 2;
    } else bytes.push(...utf8Bytes(ch));
  }
  return utf8String(bytes);
}

function encodeObject(name, value) {
  operandOf(name, 1, value, 'object');
  const pairs = [];
  const entries = [...value.entries()].sort((a, b) => compareStrings(String(a[0]), String(b[0])));
  for (const [key, val] of entries) {
    if (!isString(key)) throw builtinError(name, 'object keys must be strings');
    const values = isString(val) ? [val] : isArray(val) ? val : isSet(val) ? val.values() : null;
    if (values === null) throw builtinError(name, 'object values must be strings, arrays or sets of strings');
    for (const v of values) {
      if (!isString(v)) throw builtinError(name, 'object values must be strings, arrays or sets of strings');
      pairs.push(`${queryEscape(key)}=${queryEscape(v)}`);
    }
  }
  return pairs.join('&');
}

function decodeObject(name, value) {
  const str = operandOf(name, 1, value, 'string');
  const byKey = new Map();
  for (const part of str.split('&')) {
    if (part === '') continue;
    if (part.includes(';')) throw builtinError(name, 'invalid semicolon separator in query');
    const eq = part.indexOf('=');
    const key = queryUnescape(name, eq < 0 ? part : part.slice(0, eq));
    const val = queryUnescape(name, eq < 0 ? '' : part.slice(eq + 1));
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(val);
  }
  return objectOf([...byKey.entries()].map(([k, vs]) => [k, arrayOf(vs)]));
}

defineBuiltin('urlquery.encode', { fn: ([v]) => queryEscape(operandOf('urlquery.encode', 1, v, 'string')) });
defineBuiltin('urlquery.decode', { fn: ([v]) => queryUnescape('urlquery.decode', operandOf('urlquery.decode', 1, v, 'string')) });
defineBuiltin('urlquery.encode_object', { fn: ([v]) => encodeObject('urlquery.encode_object', v) });
defineBuiltin('urlquery.decode_object', { fn: ([v]) => decodeObject('urlquery.decode_object', v) });
