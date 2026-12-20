// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object. Its row is in DESIGN.md "Leaves".
//
// Go's net/url query escaping, as OPA exposes it. Encoding leaves the unreserved bytes
// (letters, digits, '-', '_', '.', '~') alone, writes a space as '+', and percent-encodes
// every other byte of the string's UTF-8 form with uppercase hex. Decoding turns '+' back
// into a space and each %XX into a byte; the resulting bytes are read as UTF-8 the way Go
// reads a string, so each byte that starts no well-formed sequence becomes U+FFFD and the
// scan moves on by that one byte. A malformed escape is a builtin error naming the escape
// as Go quotes it (the '%' and the two bytes after it, or fewer at the end of the string).
//
// encode_object writes key=value pairs joined by '&', keys in string order, a string value
// once and an array or set value once per element (array order, set order), escaping keys
// and values as above; an empty array or set contributes no pair. decode_object is Go's
// ParseQuery: '&'-separated segments, empty ones skipped, key and value split at the first
// '=' (no '=' means an empty value), both unescaped, repeated keys gathering their values
// in order. A segment holding a ';' is an error, as is a malformed escape; ParseQuery
// still reads the other segments, so the error reported is the first malformed escape,
// unless a ';' segment comes after it, whose error replaces it.

import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { arrayOf, isArray, isSet, isString, objectOf } from '../core/value.js';

const REPLACEMENT = '\uFFFD';

// The UTF-8 bytes of `s`; a lone surrogate, which no Go string holds, reads as U+FFFD.
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(
        0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

// The [code point, byte count] of the well-formed UTF-8 sequence starting at bytes[i], or
// null when the bytes there start none (a stray continuation, an overlong form, a
// surrogate, a value past U+10FFFF, or a sequence cut short).
function sequenceAt(bytes, i) {
  const lead = bytes[i];
  if (lead < 0x80) return [lead, 1];
  const count = lead >= 0xc0 && lead < 0xe0 ? 2 : lead >= 0xe0 && lead < 0xf0 ? 3 : lead >= 0xf0 ? 4 : 0;
  if (count === 0 || i + count > bytes.length) return null;
  let cp = lead & (0x7f >> count);
  for (let j = 1; j < count; j += 1) {
    const tail = bytes[i + j];
    if ((tail & 0xc0) !== 0x80) return null;
    cp = (cp << 6) | (tail & 0x3f);
  }
  const floor = [0, 0, 0x80, 0x800, 0x10000][count];
  if (cp < floor || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
  return [cp, count];
}

// Go's reading of UTF-8 bytes as a string: U+FFFD for each byte that starts no sequence.
function stringOfBytes(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const seq = sequenceAt(bytes, i);
    if (seq === null) {
      out += REPLACEMENT;
      i += 1;
    } else {
      out += String.fromCodePoint(seq[0]);
      i += seq[1];
    }
  }
  return out;
}

// Go's strconv.Quote of a byte string (an escape's bytes, which may cut a character in
// two): a well-formed character is quoted as core/text.js quotes it, any other byte \xNN.
function quoteBytes(bytes) {
  let out = '"';
  for (let i = 0; i < bytes.length;) {
    const seq = sequenceAt(bytes, i);
    if (seq === null) {
      out += `\\x${bytes[i].toString(16).padStart(2, '0')}`;
      i += 1;
    } else {
      out += quote(String.fromCodePoint(seq[0])).slice(1, -1);
      i += seq[1];
    }
  }
  return `${out}"`;
}

const isUnreserved = (b) =>
  (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || (b >= 0x30 && b <= 0x39) ||
  b === 0x2d || b === 0x5f || b === 0x2e || b === 0x7e;

// Go's url.QueryEscape.
function queryEscape(s) {
  let out = '';
  for (const b of utf8Bytes(s)) {
    if (isUnreserved(b)) out += String.fromCharCode(b);
    else if (b === 0x20) out += '+';
    else out += `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

function hexValue(b) {
  if (b >= 0x30 && b <= 0x39) return b - 0x30;
  if (b >= 0x41 && b <= 0x46) return b - 0x41 + 10;
  if (b >= 0x61 && b <= 0x66) return b - 0x61 + 10;
  return -1;
}

// Go's url.QueryUnescape: {text}, or {error} with Go's message for the malformed escape.
function queryUnescape(s) {
  const bytes = utf8Bytes(s);
  const out = [];
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    if (b === 0x2b) {
      out.push(0x20);
      i += 1;
    } else if (b === 0x25) {
      const hi = i + 2 < bytes.length ? hexValue(bytes[i + 1]) : -1;
      const lo = i + 2 < bytes.length ? hexValue(bytes[i + 2]) : -1;
      if (hi < 0 || lo < 0) {
        return { error: `invalid URL escape ${quoteBytes(bytes.slice(i, i + 3))}` };
      }
      out.push(hi * 16 + lo);
      i += 3;
    } else {
      out.push(b);
      i += 1;
    }
  }
  return { text: stringOfBytes(out) };
}

defineBuiltin('urlquery.encode', {
  fn: ([raw]) => queryEscape(operandOf('urlquery.encode', 1, raw, 'string')),
});

defineBuiltin('urlquery.decode', {
  fn: ([raw]) => {
    const s = operandOf('urlquery.decode', 1, raw, 'string');
    const decoded = queryUnescape(s);
    if (decoded.error !== undefined) throw builtinError('urlquery.decode', decoded.error);
    return decoded.text;
  },
});

// The strings one encode_object value stands for, checked in the order they are written.
function valuesOf(value) {
  if (isString(value)) return [value];
  if (!isArray(value) && !isSet(value)) {
    throw operandTypeError('urlquery.encode_object', 1, value, 'string', 'array', 'set');
  }
  const items = isArray(value) ? value : value.values();
  for (const item of items) {
    if (!isString(item)) throw operandTypeError('urlquery.encode_object', 1, item, 'string');
  }
  return items;
}

defineBuiltin('urlquery.encode_object', {
  fn: ([raw]) => {
    const obj = operandOf('urlquery.encode_object', 1, raw, 'object');
    const pairs = [];
    // Entries iterate in key order, which for string keys is the order Go's
    // url.Values.Encode sorts them into.
    for (const [key, value] of obj.entries()) {
      if (!isString(key)) throw operandTypeError('urlquery.encode_object', 1, key, 'string');
      for (const v of valuesOf(value)) pairs.push(`${queryEscape(key)}=${queryEscape(v)}`);
    }
    return pairs.join('&');
  },
});

defineBuiltin('urlquery.decode_object', {
  fn: ([raw]) => {
    const s = operandOf('urlquery.decode_object', 1, raw, 'string');
    const gathered = new Map();
    let error = null;
    for (const segment of s.split('&')) {
      if (segment.includes(';')) {
        error = 'invalid semicolon separator in query';
      } else if (segment !== '') {
        const eq = segment.indexOf('=');
        const key = queryUnescape(eq < 0 ? segment : segment.slice(0, eq));
        const value = queryUnescape(eq < 0 ? '' : segment.slice(eq + 1));
        const bad = key.error ?? value.error;
        if (bad !== undefined) {
          if (error === null) error = bad;
        } else {
          if (!gathered.has(key.text)) gathered.set(key.text, []);
          gathered.get(key.text).push(value.text);
        }
      }
    }
    if (error !== null) throw builtinError('urlquery.decode_object', error);
    return objectOf([...gathered].map(([key, values]) => [key, arrayOf(values)]));
  },
});
