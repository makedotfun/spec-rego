// L077-regex-template: character classes and escapes in the RE2-to-JavaScript translation of one
// delimiter-enclosed segment of regex.template_match (see ../regex-template.js).

import { builtinError } from '../../core/operands.js';

const NAME = 'regex.template_match';

// Go's regexp/syntax error, as a builtin error of regex.template_match.
export function fail(reason, expr) {
  throw builtinError(NAME, `error parsing regexp: ${reason}: \`${expr}\``);
}

// regexp.QuoteMeta, for the literal text between segments: every metacharacter escaped.
const quoteMeta = (text) => text.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&');

// One literal character as a JavaScript pattern atom, case-folded when the i flag is on.
export function literalAtom(ch, flags) {
  const js = quoteMeta(ch);
  return { js: flags.i && /\p{L}/u.test(ch) ? `(?i:${js})` : js, zero: false };
}

const POSIX = {
  alnum: '0-9A-Za-z', alpha: 'A-Za-z', ascii: '\\x00-\\x7f', blank: '\\t ', cntrl: '\\x00-\\x1f\\x7f',
  digit: '0-9', graph: '\\x21-\\x7e', lower: 'a-z', print: '\\x20-\\x7e', punct: '\\x21-\\x2f\\x3a-\\x40\\x5b-\\x60\\x7b-\\x7e',
  space: '\\t\\n\\v\\f\\r ', upper: 'A-Z', word: '0-9A-Za-z_', xdigit: '0-9A-Fa-f',
};

// The Perl classes with Go's ASCII meanings, as class fragments; a complemented one is a nested class.
const PERL_CLASS = {
  d: '0-9', D: '[^0-9]', s: '\\t\\n\\f\\r ', S: '[^\\t\\n\\f\\r ]', w: '0-9A-Za-z_', W: '[^0-9A-Za-z_]',
};
const CHAR_ESCAPE = { a: '\x07', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };

// A \p or \P name as a JavaScript Unicode property escape. Go names a category (L, Lu) or a script (Greek);
// JavaScript wants the script spelled Script=Greek. A ^ inside the braces negates, as in Go.
function unicodeClass(p, negated) {
  let name;
  if (p.s[p.i] === '{') {
    const end = p.s.indexOf('}', p.i);
    if (end < 0) fail('invalid character class range', p.s.slice(p.i - 2));
    name = p.s.slice(p.i + 1, end);
    p.i = end + 1;
  } else if (p.i < p.s.length) {
    name = p.s[p.i];
    p.i += 1;
  } else {
    fail('invalid character class range', p.s.slice(p.i - 2));
  }
  if (name.startsWith('^')) {
    negated = !negated;
    name = name.slice(1);
  }
  const prop = /^[A-Za-z]{1,2}$/.test(name) ? name : `Script=${name}`;
  const js = `\\${negated ? 'P' : 'p'}{${prop}}`;
  try {
    new RegExp(js, 'v');
  } catch {
    fail('invalid character class range', `\\p{${name}}`);
  }
  return js;
}

// The character an escape denotes. `p.i` is just past the backslash. In a class, \b is backspace, as in Go.
function escapeChar(p, inClass) {
  const ch = p.s[p.i];
  if (ch === undefined) fail('trailing backslash at end of expression', '');
  if (ch in CHAR_ESCAPE) { p.i += 1; return CHAR_ESCAPE[ch]; }
  if (ch === 'b' && inClass) { p.i += 1; return '\b'; }
  if (ch === 'x') return hexEscape(p);
  if (ch >= '0' && ch <= '7') return octalEscape(p);
  if (/[A-Za-z0-9]/.test(ch)) fail('invalid escape sequence', `\\${ch}`);
  p.i += 1;
  return ch; // an escaped punctuation or symbol is that literal character
}

function hexEscape(p) {
  const rest = p.s.slice(p.i + 1);
  const braced = /^\{([0-9A-Fa-f]+)\}/.exec(rest);
  if (braced) {
    const cp = parseInt(braced[1], 16);
    if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) fail('invalid escape sequence', `\\x${braced[0]}`);
    p.i += 1 + braced[0].length;
    return String.fromCodePoint(cp);
  }
  if (!/^[0-9A-Fa-f]{2}/.test(rest)) fail('invalid escape sequence', `\\x${rest.slice(0, 2)}`);
  p.i += 3;
  return String.fromCharCode(parseInt(rest.slice(0, 2), 16));
}

function octalEscape(p) {
  const digits = /^[0-7]{1,3}/.exec(p.s.slice(p.i))[0];
  const value = parseInt(digits, 8);
  if (value > 0xff) fail('invalid escape sequence', `\\${digits}`);
  p.i += digits.length;
  return String.fromCharCode(value);
}

// One item inside a character class: {ch} for a single character, {set} for a class fragment.
function classItem(p) {
  if (p.s.startsWith('[:', p.i)) {
    const end = p.s.indexOf(':]', p.i + 2);
    if (end >= 0) {
      let name = p.s.slice(p.i + 2, end);
      const negated = name.startsWith('^');
      if (negated) name = name.slice(1);
      if (!(name in POSIX)) fail('invalid character class range', p.s.slice(p.i, end + 2));
      p.i = end + 2;
      return { set: negated ? `[^${POSIX[name]}]` : POSIX[name] };
    }
  }
  if (p.s[p.i] === '\\') {
    const next = p.s[p.i + 1];
    if (next in PERL_CLASS) { p.i += 2; return { set: PERL_CLASS[next] }; }
    if (next === 'p' || next === 'P') { p.i += 2; return { set: unicodeClass(p, next === 'P') }; }
    p.i += 1;
    return { ch: escapeChar(p, true) };
  }
  const ch = String.fromCodePoint(p.s.codePointAt(p.i));
  p.i += ch.length;
  return { ch };
}

// A character of a class: alphanumerics as they are, everything else as a hex escape, since punctuation
// is syntax in a v-flag class and some of it may not be escaped there at all.
function classChar(ch) {
  if (/[A-Za-z0-9]/.test(ch)) return ch;
  const cp = ch.codePointAt(0);
  return cp <= 0xff ? `\\x${cp.toString(16).padStart(2, '0')}` : `\\u{${cp.toString(16)}}`;
}

// A [...] class at the parser's head, as a JavaScript class atom.
export function parseClass(p, flags) {
  const start = p.i;
  p.i += 1;
  const negated = p.s[p.i] === '^';
  if (negated) p.i += 1;
  let body = '';
  let first = true;
  for (;;) {
    if (p.i >= p.s.length) fail('missing closing ]', p.s.slice(start));
    if (p.s[p.i] === ']' && !first) { p.i += 1; break; }
    first = false;
    const item = classItem(p);
    if (p.s[p.i] === '-' && p.i + 1 < p.s.length && p.s[p.i + 1] !== ']') {
      p.i += 1;
      const hi = classItem(p);
      if (item.ch === undefined || hi.ch === undefined ||
          item.ch.codePointAt(0) > hi.ch.codePointAt(0)) {
        fail('invalid character class range', `${item.ch ?? ''}-${hi.ch ?? ''}`);
      }
      body += `${classChar(item.ch)}-${classChar(hi.ch)}`;
    } else {
      body += item.ch === undefined ? item.set : classChar(item.ch);
    }
  }
  const js = `[${negated ? '^' : ''}${body}]`;
  return { js: flags.i ? `(?i:${js})` : js, zero: false };
}

// An escape outside a class, as a list of atoms (\Q...\E is one atom per quoted character).
export function parseEscape(p, flags) {
  p.i += 1; // the backslash
  const ch = p.s[p.i];
  if (ch === 'Q') {
    p.i += 1;
    const atoms = [];
    while (p.i < p.s.length && !p.s.startsWith('\\E', p.i)) {
      const lit = String.fromCodePoint(p.s.codePointAt(p.i));
      atoms.push(literalAtom(lit, flags));
      p.i += lit.length;
    }
    if (p.i < p.s.length) p.i += 2;
    return atoms.length > 0 ? atoms : [{ js: '(?:)', zero: false }];
  }
  if (ch in PERL_CLASS) { p.i += 1; return [{ js: `[${PERL_CLASS[ch]}]`, zero: false }]; }
  if (ch === 'p' || ch === 'P') {
    p.i += 1;
    const js = unicodeClass(p, ch === 'P');
    return [{ js: flags.i ? `(?i:${js})` : js, zero: false }];
  }
  if (ch === 'A') { p.i += 1; return [{ js: '^', zero: true }]; }
  if (ch === 'z') { p.i += 1; return [{ js: '(?![\\s\\S])', zero: true }]; }
  if (ch === 'b' || ch === 'B') { p.i += 1; return [{ js: `\\${ch}`, zero: true }]; }
  return [literalAtom(escapeChar(p, false), flags)];
}

