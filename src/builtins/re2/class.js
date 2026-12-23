// L073-re2: Go's escape sequences and character classes, the parts of regexp/syntax's parser
// that read one code point or one [...] set. They work on the parser in parse.js (its text,
// position and flags) and throw Go's errors through fail, which parse.js shares.

import { PERL_CLASSES, POSIX_CLASSES } from './unicode.js';

/** Throws Go's parse error: `error parsing regexp: <code>: \`<expr>\``. */
export function fail(code, expr) {
  throw new Error(`error parsing regexp: ${code}: \`${expr}\``);
}

const isAlnum = (ch) => /[0-9A-Za-z]/.test(ch);
const unhex = (ch) => '0123456789abcdef'.indexOf(ch.toLowerCase());

// An ordinary escape at pos, returning its code point: \a \f \n \r \t \v, octal, \xHH, \x{...},
// and any escaped ASCII non-alphanumeric as itself. \1 alone is a backreference: invalid.
export function parseEscape(p) {
  const start = p.pos;
  p.pos += 1;
  if (p.pos >= p.s.length) fail('trailing backslash at end of expression', '');
  const ch = p.s[p.pos];
  const simple = { a: 7, f: 12, n: 10, r: 13, t: 9, v: 11 };
  if (simple[ch] !== undefined) { p.pos += 1; return simple[ch]; }
  if (ch >= '0' && ch <= '7') return octal(p, start);
  if (ch === 'x') return hex(p, start);
  if (ch.codePointAt(0) < 0x80 && !isAlnum(ch)) { p.pos += 1; return ch.codePointAt(0); }
  p.rune();
  fail('invalid escape sequence', p.s.slice(start, p.pos));
  return 0;
}

function octal(p, start) {
  const first = p.s[p.pos];
  const next = p.s[p.pos + 1];
  if (first !== '0' && !(next >= '0' && next <= '7')) {
    p.pos += 1;
    fail('invalid escape sequence', p.s.slice(start, p.pos));
  }
  let value = 0;
  for (let i = 0; i < 3 && p.s[p.pos] >= '0' && p.s[p.pos] <= '7'; i += 1) {
    value = value * 8 + Number(p.s[p.pos]);
    p.pos += 1;
  }
  return value;
}

function hex(p, start) {
  p.pos += 1; // the x
  if (p.peek() === '{') {
    p.pos += 1;
    let value = 0;
    let digits = 0;
    for (;;) {
      const ch = p.peek();
      if (ch === '}' && digits > 0) { p.pos += 1; return value; }
      if (ch === undefined || unhex(ch) < 0 || value * 16 + unhex(ch) > 0x10ffff) {
        if (ch !== undefined) p.rune();
        fail('invalid escape sequence', p.s.slice(start, p.pos));
      }
      value = value * 16 + unhex(ch);
      digits += 1;
      p.pos += 1;
    }
  }
  const pair = p.s.slice(p.pos, p.pos + 2);
  p.pos += Math.min(2, p.s.length - p.pos);
  if (pair.length < 2 || unhex(pair[0]) < 0 || unhex(pair[1]) < 0) {
    fail('invalid escape sequence', p.s.slice(start, p.pos));
  }
  return unhex(pair[0]) * 16 + unhex(pair[1]);
}

function classChar(p, classStart) {
  if (p.pos >= p.s.length) fail('missing closing ]', p.s.slice(classStart));
  if (p.peek() === '\\') return parseEscape(p);
  return p.rune();
}

// [ ... ] with an optional leading ^; a ']' or '-' first is a literal, POSIX [:name:] and
// \p/\d items union in, and a range whose end is below its start is Go's error.
export function parseClass(p) {
  const start = p.pos;
  p.pos += 1;
  let neg = false;
  if (p.peek() === '^') { neg = true; p.pos += 1; }
  const ranges = { ranges: [], neg: false };
  const items = [ranges];
  let first = true;
  for (;;) {
    if (p.pos < p.s.length && p.peek() === ']' && !first) {
      p.pos += 1;
      break;
    }
    first = false;
    if (classItem(p, items, ranges)) continue;
    const from = p.pos;
    const lo = classChar(p, start);
    let hi = lo;
    if (p.s[p.pos] === '-' && p.pos + 1 < p.s.length && p.s[p.pos + 1] !== ']') {
      p.pos += 1;
      hi = classChar(p, start);
      if (hi < lo) fail('invalid character class range', p.s.slice(from, p.pos));
    }
    ranges.ranges.push([lo, hi]);
  }
  return {
    k: 'class',
    items: items.filter((it) => it.prop !== undefined || it.ranges.length > 0),
    neg,
    fold: p.flags.i,
  };
}

// A POSIX, Unicode or Perl item inside a class; true when one was taken.
function classItem(p, items, ranges) {
  if (p.s.startsWith('[:', p.pos)) {
    const end = p.s.indexOf(':]', p.pos + 2);
    if (end >= 0) {
      const name = p.s.slice(p.pos, end + 2);
      const table = POSIX_CLASSES[name];
      if (table === undefined) fail('invalid character class range', name);
      p.pos = end + 2;
      if (name[2] === '^') items.push({ ranges: table, neg: true });
      else ranges.ranges.push(...table);
      return true;
    }
  }
  const ch = p.s[p.pos + 1];
  if (p.peek() === '\\' && (ch === 'p' || ch === 'P')) {
    items.push(p.unicodeItem());
    return true;
  }
  if (p.peek() === '\\' && ch !== undefined && 'dDsSwW'.includes(ch)) {
    p.pos += 2;
    const table = PERL_CLASSES[ch.toLowerCase()];
    if (ch < 'a') items.push({ ranges: table, neg: true });
    else ranges.ranges.push(...table);
    return true;
  }
  return false;
}
