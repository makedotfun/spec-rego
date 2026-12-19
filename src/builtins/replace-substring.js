// L060-replace-substring: replace, strings.replace_n, substring. Its row is in DESIGN.md "Leaves".
//
// OPA's replace and strings.replace_n work on the string's bytes (Go's strings.ReplaceAll and
// strings.NewReplacer), not its runes: an empty search string matches before every byte and at the end, so
// replacing in a multi-byte string can split a UTF-8 sequence and the answer holds invalid bytes, which every
// later reading of the value (JSON output, counting, substring) sees as one U+FFFD per invalid byte. This
// module therefore encodes its operands to UTF-8 bytes, scans bytes, and decodes the answer the same way:
// a valid sequence is its code point, an invalid byte is U+FFFD.
//
// strings.replace_n tries its patterns in the pattern object's key order (compare() order, which for strings
// is Go's byte order): at each position the first pattern that matches wins, however long a later one is, and
// the replaced text is not re-scanned. An empty pattern is first in that order; it inserts its replacement at
// every position, before any non-empty match at the same position and at the end, and the scan then still
// tries the non-empty patterns there, advancing one byte when none matches.
//
// substring counts code points. Its offset and length are read with util.Atoi64's rule (digits, a sign, zeros
// after a decimal point, at most 19 characters after the sign, in int64 range); a number outside that form is
// the floating-point operand error, however whole its value (1e1, 1e100). A negative offset is the builtin
// error "negative offset"; a negative length, any negative length, means the rest of the string, and an
// offset past the end is the empty string.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isObject } from '../core/value.js';

// The UTF-8 encoding of `s` as an array of bytes; a lone surrogate encodes as U+FFFD.
function utf8(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

// The code point of the valid UTF-8 sequence at bytes[i], as [codePoint, width], or null when the byte at i
// does not begin one (a stray continuation, an overlong form, a surrogate, past U+10FFFF, or a truncated
// sequence): Go's utf8.DecodeRune, which answers RuneError of width 1 for each such byte.
function decodeAt(bytes, i) {
  const b0 = bytes[i];
  if (b0 < 0x80) return [b0, 1];
  const cont = (j) => j < bytes.length && (bytes[j] & 0xc0) === 0x80;
  if (b0 >= 0xc2 && b0 <= 0xdf && cont(i + 1)) return [((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f), 2];
  if (b0 >= 0xe0 && b0 <= 0xef && cont(i + 1) && cont(i + 2)) {
    const cp = ((b0 & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
    const floor = b0 === 0xe0 ? 0x800 : 0;
    if (cp >= floor && !(cp >= 0xd800 && cp <= 0xdfff)) return [cp, 3];
    return null;
  }
  if (b0 >= 0xf0 && b0 <= 0xf4 && cont(i + 1) && cont(i + 2) && cont(i + 3)) {
    const cp = ((b0 & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
    if (cp >= 0x10000 && cp <= 0x10ffff) return [cp, 4];
    return null;
  }
  return null;
}

// The string of `bytes` read as UTF-8, an invalid byte as U+FFFD.
function fromUtf8(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const decoded = decodeAt(bytes, i);
    if (decoded === null) {
      out += '\ufffd';
      i += 1;
    } else {
      out += String.fromCodePoint(decoded[0]);
      i += decoded[1];
    }
  }
  return out;
}

// Whether `pattern` matches `bytes` at `i`.
function matchesAt(bytes, i, pattern) {
  if (i + pattern.length > bytes.length) return false;
  for (let j = 0; j < pattern.length; j += 1) if (bytes[i + j] !== pattern[j]) return false;
  return true;
}

// Go's strings.ReplaceAll over bytes: non-overlapping matches, an empty search matching before every byte
// and at the end.
function replaceAll(s, old, replacement) {
  const bytes = utf8(s);
  const search = utf8(old);
  const insert = utf8(replacement);
  const out = [];
  if (search.length === 0) {
    for (const byte of bytes) out.push(...insert, byte);
    out.push(...insert);
    return fromUtf8(out);
  }
  for (let i = 0; i < bytes.length;) {
    if (matchesAt(bytes, i, search)) {
      out.push(...insert);
      i += search.length;
    } else {
      out.push(bytes[i]);
      i += 1;
    }
  }
  return fromUtf8(out);
}

function replace([s, old, replacement], { name }) {
  operandOf(name, 1, s, 'string');
  operandOf(name, 2, old, 'string');
  operandOf(name, 3, replacement, 'string');
  return replaceAll(s, old, replacement);
}

// The [pattern, replacement] byte pairs of the pattern object, in key order, the empty pattern's replacement
// apart (null when there is none). A non-string key or value is OPA's own operand error.
function patternsOf(name, obj) {
  const pairs = [];
  let empty = null;
  for (const [key, value] of obj.entries()) {
    if (typeof key !== 'string') throw operandError(name, 1, 'non-string key found in pattern object');
    if (typeof value !== 'string') throw operandError(name, 1, 'non-string value found in pattern object');
    if (key === '') empty = utf8(value);
    else pairs.push([key, utf8(key), utf8(value)]);
  }
  pairs.sort((a, b) => compareStrings(a[0], b[0]));
  return { pairs, empty };
}

function replaceN([obj, s], { name }) {
  if (!isObject(obj)) operandOf(name, 1, obj, 'object');
  operandOf(name, 2, s, 'string');
  const { pairs, empty } = patternsOf(name, obj);
  const bytes = utf8(s);
  const out = [];
  for (let i = 0; i <= bytes.length;) {
    if (empty !== null) out.push(...empty);
    if (i === bytes.length) break;
    const hit = pairs.find(([, pattern]) => matchesAt(bytes, i, pattern));
    if (hit === undefined) {
      out.push(bytes[i]);
      i += 1;
    } else {
      out.push(...hit[2]);
      i += hit[1].length;
    }
  }
  return fromUtf8(out);
}

// util.Atoi64's form: an optional sign, digits, and a decimal point only when zeros follow it, at most 19
// characters after the sign and the value in int64 range; null outside that form or range. The text is a
// JSON number's, so no other shape reaches here.
function atoi64(text) {
  const m = /^(-?)([0-9]+)(?:\.0+)?$/.exec(text);
  if (m === null || text.length - m[1].length > 19) return null;
  const n = BigInt(m[2]) * (m[1] === '-' ? -1n : 1n);
  return n >= -(2n ** 63n) && n < 2n ** 63n ? n : null;
}

// The int64 of the number operand at `pos`, or the floating-point operand error.
function intOperand(name, pos, value) {
  operandOf(name, pos, value, 'number');
  const n = atoi64(value.text);
  if (n === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return n;
}

function substring([s, offset, length], { name }) {
  operandOf(name, 1, s, 'string');
  const start = intOperand(name, 2, offset);
  const count = intOperand(name, 3, length);
  if (start < 0n) throw builtinError(name, 'negative offset');
  const runes = [...s];
  if (start >= BigInt(runes.length)) return '';
  const from = Number(start);
  const to = count < 0n ? runes.length : Math.min(runes.length, from + Number(count));
  return runes.slice(from, to).join('');
}

defineBuiltin('replace', { fn: replace });
defineBuiltin('strings.replace_n', { fn: replaceN });
defineBuiltin('substring', { fn: substring });
