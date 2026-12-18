// L073. The consumed portion of a malformed escape or range is part of Go's diagnostic.
// Based on regexp/syntax/parse.go, Copyright 2011 The Go Authors. All rights reserved. BSD-3-Clause.

import { builtinError } from '../operands.js';
import { CODES, regoError } from '../errors.js';
import { remainder, asciiClass, classLiteral, hex, interval, unicodeClass, word } from './classes.js';

const escapes = new Map(Object.entries({ a: '\x07', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }));
const octal = c => c >= '0' && c <= '7';
// Go also declares ErrInvalidCharClass and ErrInternalError, but Perl parsing never raises them.
const reasons = {
  ErrInternalError: 'regexp/syntax: internal error',
  ErrInvalidCharClass: 'invalid character class',
  ErrInvalidCharRange: 'invalid character class range',
  ErrInvalidEscape: 'invalid escape sequence',
  ErrInvalidNamedCapture: 'invalid named capture',
  ErrInvalidPerlOp: 'invalid or unsupported Perl syntax',
  ErrInvalidRepeatOp: 'invalid nested repetition operator',
  ErrInvalidRepeatSize: 'invalid repeat count',
  ErrInvalidUTF8: 'invalid UTF-8',
  ErrMissingBracket: 'missing closing ]',
  ErrMissingParen: 'missing closing )',
  ErrMissingRepeatArgument: 'missing argument to repetition operator',
  ErrTrailingBackslash: 'trailing backslash at end of expression',
  ErrUnexpectedParen: 'unexpected )',
  ErrNestingDepth: 'expression nests too deeply',
  ErrLarge: 'expression too large',
};

export function scanner(source, name) {
  const s = { source, i: 0, flags: new Set(), names: [''] };
  s.fail = (code, fragment = source) => {
    const message = 'error parsing regexp: ' + reasons[code] + ': `' + fragment.toWellFormed() + '`';
    throw name ? builtinError(name, message) : regoError(CODES.evalBuiltin, message);
  };
  s.take = () => {
    const n = source.codePointAt(s.i);
    if (n === undefined) return '';
    if (n >= 0xd800 && n <= 0xdfff) s.fail('ErrInvalidUTF8', source.slice(s.i));
    s.i += n > 0xffff ? 2 : 1;
    return String.fromCodePoint(n);
  };
  // A name is read as a span rather than by take(). Check its UTF-8 validity before
  // reporting malformed syntax, including when the closing delimiter is missing.
  s.span = (start, end = source.length) => {
    const part = source.slice(start, end);
    if (!part.isWellFormed()) {
      let i = 0;
      for (const ch of part) {
        if (!ch.isWellFormed()) s.fail('ErrInvalidUTF8', part.slice(i));
        i += ch.length;
      }
    }
    return part;
  };
  s.drop = token => {
    if (!source.startsWith(token, s.i)) return false;
    s.i += token.length;
    return true;
  };
  return s;
}

function hexadecimal(s) {
  if (!s.drop('{')) {
    const a = s.take();
    const b = s.take();
    if (hex(a) && hex(b)) return parseInt(a + b, 16);
    return;
  }
  let n = 0;
  const digits = s.i;
  while (s.i < s.source.length) {
    const c = s.take();
    if (c === '}' && s.i > digits + 1) return n;
    if (!hex(c)) return;
    n = n * 16 + parseInt(c, 16);
    if (n > 0x10ffff) return;
  }
}

// The backslash has already been consumed. A single nonzero octal digit would be a backreference.
export function escapedRune(s) {
  const at = s.i - 1;
  const c = s.take();
  if (!c) s.fail('ErrTrailingBackslash', '');
  if (escapes.has(c)) return escapes.get(c);
  if (c < '\x80' && (!word(c) || c === '_')) return c;
  if (octal(c) && (c === '0' || octal(s.source[s.i]))) {
    let n = Number(c);
    for (let i = 0; i < 2 && octal(s.source[s.i]); i++) n = n * 8 + Number(s.take());
    return String.fromCodePoint(n);
  }
  if (c === 'x') {
    const n = hexadecimal(s);
    if (n !== undefined) return String.fromCodePoint(n);
  }
  s.fail('ErrInvalidEscape', s.source.slice(at, s.i));
}

export function escapedClass(s) {
  const c = s.source[s.i];
  if (!c) return;
  const fold = s.flags.has('i');
  if (c !== 'p' && c !== 'P') {
    const cls = asciiClass(c, fold, false);
    if (cls) s.i++;
    return cls;
  }
  const start = s.i++ - 1;
  let key = s.take();
  if (key === '{') {
    const end = s.source.indexOf('}', s.i);
    if (end < 0) s.fail('ErrInvalidCharRange', s.span(start));
    key = s.span(s.i, end);
    s.i = end + 1;
  }
  const cls = unicodeClass(key, fold, c === 'P');
  if (!cls) s.fail('ErrInvalidCharRange', s.source.slice(start, s.i));
  return cls;
}

function namedClass(s) {
  const start = s.i;
  if (!s.source.startsWith('[:', start)) return;
  const end = s.source.indexOf(':]', start + 2);
  if (end < 0) return;
  s.i = end + 2;
  const cls = asciiClass(s.source.slice(start + 2, end), s.flags.has('i'), true);
  if (!cls) s.fail('ErrInvalidCharRange', s.source.slice(start, s.i));
  return cls;
}

function range(s) {
  const at = s.i;
  const escape = s.drop('\\');
  if (escape) {
    const cls = escapedClass(s);
    if (cls) return cls;
  }
  const lo = (escape ? escapedRune(s) : s.take()).codePointAt(0);
  let hi = lo;
  if (s.i + 1 < s.source.length && s.source[s.i + 1] !== ']' && s.drop('-')) {
    hi = (s.drop('\\') ? escapedRune(s) : s.take()).codePointAt(0);
    if (hi < lo) s.fail('ErrInvalidCharRange', s.source.slice(at, s.i));
  }
  return interval(lo, hi, s.flags.has('i'));
}

export function bracket(s) {
  const start = s.i - 1;
  const negative = s.drop('^');
  const entries = [];
  let chars = new Set();
  let runes = 0;
  let width = 0;
  do {
    if (s.i === s.source.length) s.fail('ErrMissingBracket', s.source.slice(start));
    const cls = namedClass(s) ?? range(s);
    entries.push(cls.test);
    if (chars && cls.chars) {
      for (const c of cls.chars) chars.add(c);
    } else chars = null;
    runes += cls.runes;
    width += cls.width ?? 0;
  } while (!s.drop(']'));
  const test = c => entries.some(check => check(c)) !== negative;
  if (negative) chars = remainder(test, width);
  const simple = chars && classLiteral(chars);
  return { test, runes, simple };
}
