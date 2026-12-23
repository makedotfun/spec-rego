// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its row is in
// DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/encoding.go) over Go's net/url:
// - encode is url.QueryEscape: the UTF-8 bytes of the string, [A-Za-z0-9-_.~] kept, a space as '+',
//   every other byte %XX with uppercase hex. A lone surrogate encodes as U+FFFD, as Go's UTF-8 does.
// - decode is url.QueryUnescape: '+' is a space, %XX (either hex case) is a byte, and the bytes read
//   back as UTF-8 with U+FFFD for each invalid byte. A bad escape is an eval_builtin_error with Go's
//   message, `invalid URL escape "%zz"` (the escape as written, cut at the string's end).
// - encode_object builds url.Values from an object whose values are a string, an array of strings or
//   a set of strings (a set in compare() order, an array in its own), then Values.Encode: keys sorted
//   bytewise, each key and value QueryEscape'd, pairs joined with '&'. Any other value is OPA's
//   operand error `values must be string, array[string], or set[string]`.
// - decode_object is url.ParseQuery: '&'-separated key=value parts (a part without '=' has value ''),
//   empty parts skipped, '+' and %XX decoded in key and value, repeated keys gathered into an array
//   in the order seen. A part holding ';' fails with `invalid semicolon separator in query` and a bad
//   escape with Go's message; either makes the whole call that error.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compareStrings, isArray, isSet, objectOf } from '../core/value.js';

const HEX = '0123456789ABCDEF';

function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

function utf8SeqLen(bytes, i) {
  const b0 = bytes[i];
  const cont = (j, lo, hi) => j < bytes.length && bytes[j] >= lo && bytes[j] <= hi;
  if (b0 >= 0xc2 && b0 <= 0xdf) return cont(i + 1, 0x80, 0xbf) ? 2 : 0;
  if (b0 === 0xe0) return cont(i + 1, 0xa0, 0xbf) && cont(i + 2, 0x80, 0xbf) ? 3 : 0;
  if (b0 >= 0xe1 && b0 <= 0xec) return cont(i + 1, 0x80, 0xbf) && cont(i + 2, 0x80, 0xbf) ? 3 : 0;
  if (b0 === 0xed) return cont(i + 1, 0x80, 0x9f) && cont(i + 2, 0x80, 0xbf) ? 3 : 0;
  if (b0 >= 0xee && b0 <= 0xef) return cont(i + 1, 0x80, 0xbf) && cont(i + 2, 0x80, 0xbf) ? 3 : 0;
  if (b0 === 0xf0) return cont(i + 1, 0x90, 0xbf) && cont(i + 2, 0x80, 0xbf) && cont(i + 3, 0x80, 0xbf) ? 4 : 0;
  if (b0 >= 0xf1 && b0 <= 0xf3) return cont(i + 1, 0x80, 0xbf) && cont(i + 2, 0x80, 0xbf) && cont(i + 3, 0x80, 0xbf) ? 4 : 0;
  if (b0 === 0xf4) return cont(i + 1, 0x80, 0x8f) && cont(i + 2, 0x80, 0xbf) && cont(i + 3, 0x80, 0xbf) ? 4 : 0;
  return 0;
}

function utf8Text(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    if (bytes[i] < 0x80) {
      out += String.fromCodePoint(bytes[i]);
      i += 1;
      continue;
    }
    const len = utf8SeqLen(bytes, i);
    if (len === 0) {
      out += '�';
      i += 1;
      continue;
    }
    let cp = bytes[i] & (0x7f >> len);
    for (let j = 1; j < len; j += 1) cp = (cp << 6) | (bytes[i + j] & 0x3f);
    out += String.fromCodePoint(cp);
    i += len;
  }
  return out;
}

const kept = (b) => (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || (b >= 0x30 && b <= 0x39)
  || b === 0x2d || b === 0x5f || b === 0x2e || b === 0x7e;

function queryEscape(text) {
  let out = '';
  for (const b of utf8Bytes(text)) {
    if (kept(b)) out += String.fromCodePoint(b);
    else if (b === 0x20) out += '+';
    else out += `%${HEX[b >> 4]}${HEX[b & 15]}`;
  }
  return out;
}

class EscapeError extends Error {}

const hexValue = (ch) => '0123456789abcdef'.indexOf(ch.toLowerCase());

function queryUnescape(text) {
  const bytes = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '+') {
      bytes.push(0x20);
      i += 1;
    } else if (ch === '%') {
      const esc = text.slice(i, i + 3);
      const hi = esc.length > 1 ? hexValue(esc[1]) : -1;
      const lo = esc.length > 2 ? hexValue(esc[2]) : -1;
      if (hi < 0 || lo < 0) throw new EscapeError(`invalid URL escape "${esc}"`);
      bytes.push((hi << 4) | lo);
      i += 3;
    } else {
      const cp = text.codePointAt(i);
      bytes.push(...utf8Bytes(String.fromCodePoint(cp)));
      i += cp > 0xffff ? 2 : 1;
    }
  }
  return utf8Text(bytes);
}

const stringArg = (name, args) => operandOf(name, 1, args[0], 'string');

function unescapeOrThrow(name, text) {
  try {
    return queryUnescape(text);
  } catch (e) {
    if (e instanceof EscapeError) throw builtinError(name, e.message);
    throw e;
  }
}

defineBuiltin('urlquery.encode', { fn: (args) => queryEscape(stringArg('urlquery.encode', args)) });

defineBuiltin('urlquery.decode', {
  fn: (args) => unescapeOrThrow('urlquery.decode', stringArg('urlquery.decode', args)),
});

// A non-string key's name: OPA reads the object through ast.JSON, where such a key becomes its JSON text.
function jsonText(v) {
  if (typeof v === 'string') return JSON.stringify(v);
  if (isArray(v) || isSet(v)) return `[${(isSet(v) ? v.values() : v).map(jsonText).join(',')}]`;
  if (v !== null && typeof v === 'object' && 'entries' in v) {
    const named = v.entries().map(([k, x]) => [typeof k === 'string' ? k : jsonText(k), x]);
    named.sort((a, b) => compareStrings(a[0], b[0]));
    return `{${named.map(([k, x]) => `${JSON.stringify(k)}:${jsonText(x)}`).join(',')}}`;
  }
  if (v === null || v === true || v === false) return String(v);
  return v.text;
}

const valuesError = () => operandError('urlquery.encode_object', 1,
  'values must be string, array[string], or set[string]');

function valuesOf(value) {
  if (typeof value === 'string') return [value];
  if (isArray(value) || isSet(value)) {
    const items = isSet(value) ? value.values() : value;
    for (const item of items) if (typeof item !== 'string') throw valuesError();
    return items;
  }
  throw valuesError();
}

defineBuiltin('urlquery.encode_object', {
  fn: (args) => {
    const obj = operandOf('urlquery.encode_object', 1, args[0], 'object');
    const pairs = [];
    for (const [key, value] of obj.entries()) {
      const name = typeof key === 'string' ? key : jsonText(key);
      for (const v of valuesOf(value)) pairs.push([name, v]);
    }
    pairs.sort((a, b) => compareStrings(a[0], b[0]));
    return pairs.map(([k, v]) => `${queryEscape(k)}=${queryEscape(v)}`).join('&');
  },
});

defineBuiltin('urlquery.decode_object', {
  fn: (args) => {
    const text = stringArg('urlquery.decode_object', args);
    const gathered = new Map();
    let failure = null;
    for (const part of text.split('&')) {
      if (part === '') continue;
      if (part.includes(';')) {
        failure ??= 'invalid semicolon separator in query';
        continue;
      }
      const eq = part.indexOf('=');
      const rawKey = eq < 0 ? part : part.slice(0, eq);
      const rawValue = eq < 0 ? '' : part.slice(eq + 1);
      let key;
      let value;
      try {
        key = queryUnescape(rawKey);
        value = queryUnescape(rawValue);
      } catch (e) {
        if (!(e instanceof EscapeError)) throw e;
        failure ??= e.message;
        continue;
      }
      if (key === '') continue;
      if (!gathered.has(key)) gathered.set(key, []);
      gathered.get(key).push(value);
    }
    if (failure !== null) throw builtinError('urlquery.decode_object', failure);
    return objectOf([...gathered].map(([k, vs]) => [k, arrayOf(vs)]));
  },
});
