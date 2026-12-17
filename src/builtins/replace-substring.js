// L060-replace-substring: replace, strings.replace_n, substring. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/strings.go (builtinReplace, builtinReplaceN, builtinSubstring) over Go's strings.NewReplacer
// and strings.Split; Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md). Go's
// Replacer walks UTF-8 bytes: of several patterns matching at a position the earliest argument wins, and an empty
// pattern ("") matches before every byte and at the end, so it can split a multi-byte character (its torn bytes
// read back as U+FFFD). substring counts code points, refuses a negative offset with `negative offset`, and a
// negative length means "to the end". strings.replace_n reads its patterns from an object in compare() order of
// the keys.

import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isObject, isString } from '../core/value.js';

const EMPTY = '';

/** util.Atoi64 over a number's text: the signed 64-bit integer, or null (Go's IntOperand refusal). */
function atoi64(text) {
  let sign = 1;
  let start = 0;
  const first = text[0];
  if (first === '-' || first === '+') {
    sign = first === '-' ? -1 : 1;
    start = 1;
  }
  const body = text.slice(start);
  if (body.length < 1 || body.length > 19) return null;
  let dot = -1;
  let digits = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '.') {
      if (dot !== -1) return null;
      dot = i;
    } else if (ch < '0' || ch > '9') {
      return null;
    } else if (dot !== -1) {
      if (ch !== '0') return null;
    } else {
      digits += ch;
    }
  }
  const mag = digits === '' ? 0n : BigInt(digits);
  if (sign > 0) return mag < 2n ** 63n ? mag : null;
  return mag <= 2n ** 63n ? -mag : null;
}

function intOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const index = atoi64(value.text);
  if (index === null) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return index;
}

/** The UTF-8 bytes of a well-formed string (a lone surrogate reads as U+FFFD, as Go's encoder would). */
function utf8Bytes(text) {
  const out = [];
  for (const ch of text) {
    const raw = ch.codePointAt(0);
    const cp = raw >= 0xd800 && raw <= 0xdfff ? 0xfffd : raw;
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 + (cp >> 6), 0x80 + (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 + (cp >> 12), 0x80 + ((cp >> 6) & 0x3f), 0x80 + (cp & 0x3f));
    } else {
      out.push(0xf0 + (cp >> 18), 0x80 + ((cp >> 12) & 0x3f), 0x80 + ((cp >> 6) & 0x3f), 0x80 + (cp & 0x3f));
    }
  }
  return out;
}

function isCont(bytes, at) {
  return at < bytes.length && (bytes[at] & 0xc0) === 0x80;
}

function decodeThree(bytes, at, b0) {
  if (at + 2 >= bytes.length) return [0xfffd, 1];
  const b1 = bytes[at + 1];
  const lo = b0 === 0xe0 ? 0xa0 : 0x80;
  const hi = b0 === 0xed ? 0x9f : 0xbf;
  if (!isCont(bytes, at + 1) || b1 < lo || b1 > hi || !isCont(bytes, at + 2)) return [0xfffd, 1];
  return [((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (bytes[at + 2] & 0x3f), 3];
}

function decodeFour(bytes, at, b0) {
  if (at + 3 >= bytes.length) return [0xfffd, 1];
  const b1 = bytes[at + 1];
  const lo = b0 === 0xf0 ? 0x90 : 0x80;
  const hi = b0 === 0xf4 ? 0x8f : 0xbf;
  if (!isCont(bytes, at + 1) || b1 < lo || b1 > hi) return [0xfffd, 1];
  if (!isCont(bytes, at + 2) || !isCont(bytes, at + 3)) return [0xfffd, 1];
  const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((bytes[at + 2] & 0x3f) << 6) | (bytes[at + 3] & 0x3f);
  return [cp, 4];
}

/** One UTF-8 rune at `at`: [codePoint, size]; an invalid byte is U+FFFD of size 1, as utf8.DecodeRuneInString. */
function decodeRune(bytes, at) {
  const b0 = bytes[at];
  if (b0 < 0x80) return [b0, 1];
  if (b0 >= 0xc2 && b0 <= 0xdf) {
    if (!isCont(bytes, at + 1)) return [0xfffd, 1];
    return [((b0 & 0x1f) << 6) | (bytes[at + 1] & 0x3f), 2];
  }
  if (b0 >= 0xe0 && b0 <= 0xef) return decodeThree(bytes, at, b0);
  if (b0 >= 0xf0 && b0 <= 0xf4) return decodeFour(bytes, at, b0);
  return [0xfffd, 1];
}

function utf8Text(bytes) {
  let out = '';
  for (let at = 0; at < bytes.length; ) {
    const [cp, size] = decodeRune(bytes, at);
    out += String.fromCodePoint(cp);
    at += size;
  }
  return out;
}

/** Whether `pattern` matches the bytes at `at`. */
function matchesAt(bytes, at, pattern) {
  if (at + pattern.length > bytes.length) return false;
  for (let k = 0; k < pattern.length; k += 1) if (bytes[at + k] !== pattern[k]) return false;
  return true;
}

/** Go's genericReplacer.WriteString over the byte string: pairs in priority order (earliest argument first). */
function replaceBytes(bytes, pairs) {
  const out = [];
  let last = 0;
  let prevEmpty = false;
  for (let at = 0; at <= bytes.length; ) {
    let chosen = null;
    for (const pair of pairs) {
      if (pair.old.length === 0 ? !prevEmpty : matchesAt(bytes, at, pair.old)) {
        chosen = pair;
        break;
      }
    }
    if (chosen !== null) {
      for (let k = last; k < at; k += 1) out.push(bytes[k]);
      out.push(...chosen.repl);
      at += chosen.old.length;
      last = at;
      prevEmpty = chosen.old.length === 0;
      continue;
    }
    prevEmpty = false;
    at += 1;
  }
  for (let k = last; k < bytes.length; k += 1) out.push(bytes[k]);
  return utf8Text(out);
}

function replaceAll(text, pairs) {
  const bytePairs = pairs.map(([oldText, newText]) => ({ old: utf8Bytes(oldText), repl: utf8Bytes(newText) }));
  return replaceBytes(utf8Bytes(text), bytePairs);
}

function replaceCall([text, old, replacement]) {
  if (!isString(text)) throw operandTypeError('replace', 1, text, 'string');
  if (!isString(old)) throw operandTypeError('replace', 2, old, 'string');
  if (!isString(replacement)) throw operandTypeError('replace', 3, replacement, 'string');
  if (old !== '' && !text.includes(old)) return text;
  const out = replaceAll(text, [[old, replacement]]);
  return out === text ? text : out;
}

function replaceN([patterns, text]) {
  if (!isObject(patterns)) throw operandTypeError('strings.replace_n', 1, patterns, 'object');
  if (!isString(text)) throw operandTypeError('strings.replace_n', 2, text, 'string');
  const pairs = [];
  for (const [key, value] of patterns.entries()) {
    if (!isString(key)) throw operandError('strings.replace_n', 1, 'non-string key found in pattern object');
    if (!isString(value)) throw operandError('strings.replace_n', 1, 'non-string value found in pattern object');
    pairs.push([key, value]);
  }
  if (pairs.length === 0) return text;
  const out = replaceAll(text, pairs);
  return out === text ? text : out;
}

function substring([text, startValue, lengthValue]) {
  if (!isString(text)) throw operandTypeError('substring', 1, text, 'string');
  const start = intOperand('substring', 2, startValue);
  const length = intOperand('substring', 3, lengthValue);
  if (start < 0n) throw builtinError('substring', 'negative offset');
  if (text === '') return EMPTY;
  const runes = Array.from(text);
  if (start >= BigInt(runes.length)) return EMPTY;
  if (start === 0n && length >= BigInt(runes.length)) return text;
  const from = Number(start);
  if (length < 0n) return runes.slice(from).join('');
  const remaining = BigInt(runes.length) - start;
  const take = length < remaining ? length : remaining;
  return runes.slice(from, from + Number(take)).join('');
}

defineBuiltin('replace', { fn: replaceCall });
defineBuiltin('strings.replace_n', { fn: replaceN });
defineBuiltin('substring', { fn: substring });
