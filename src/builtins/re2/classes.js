// L073-re2: the character-class half of the RE2-to-JavaScript translation (see ../re2.js): POSIX and
// Perl classes as ranges, \p names, escapes, and [...] classes (nested classes and && intersection
// included, emitted in JavaScript's v-flag set notation), in Go's error words.

import { CODES, regoError } from '../../core/errors.js';

// The POSIX classes as code-point ranges (Go's ASCII definitions).
const POSIX = {
  alnum: [[48, 57], [65, 90], [97, 122]],
  alpha: [[65, 90], [97, 122]],
  ascii: [[0, 127]],
  blank: [[9, 9], [32, 32]],
  cntrl: [[0, 31], [127, 127]],
  digit: [[48, 57]],
  graph: [[33, 126]],
  lower: [[97, 122]],
  print: [[32, 126]],
  punct: [[33, 47], [58, 64], [91, 96], [123, 126]],
  space: [[9, 13], [32, 32]],
  upper: [[65, 90]],
  word: [[48, 57], [65, 90], [95, 95], [97, 122]],
  xdigit: [[48, 57], [65, 70], [97, 102]],
};
// Perl classes as ranges: \d, \s (Go's, without \v) and \w; the capitals are their complements.
const PERL = { d: [[48, 57]], s: [[9, 10], [12, 13], [32, 32]], w: POSIX.word };
const SIMPLE = { a: 7, f: 12, n: 10, r: 13, t: 9, v: 11 };
const MAX_RUNE = 0x10ffff;

// Go's regexp/syntax error, bare: the builtin that asked for the pattern adds its own name.
export function parseError(_p, reason, fragment) {
  throw regoError(CODES.evalBuiltin, `error parsing regexp: ${reason}: \`${fragment}\``);
}

// A literal code point outside a class, escaped where JavaScript needs it.
export function literalText(cp) {
  const ch = String.fromCodePoint(cp);
  if ('^$\\.*+?()[]{}|'.includes(ch)) return `\\${ch}`;
  return cp < 32 || cp === 127 || (cp >= 0xd800 && cp <= 0xdfff) ? `\\u{${cp.toString(16)}}` : ch;
}

// A literal code point inside a class.
function classText(cp) {
  const ch = String.fromCodePoint(cp);
  if ('\\]^-['.includes(ch) || '&(){}|/'.includes(ch)) return `\\${ch}`;
  return cp < 32 || cp === 127 || (cp >= 0xd800 && cp <= 0xdfff) ? `\\u{${cp.toString(16)}}` : ch;
}

// Ranges as a class fragment; complement inverts them over all code points.
function rangesText(ranges, complement) {
  const list = [];
  let next = 0;
  for (const [lo, hi] of ranges) {
    if (complement && lo > next) list.push([next, lo - 1]);
    if (!complement) list.push([lo, hi]);
    next = Math.max(next, hi + 1);
  }
  if (complement && next <= MAX_RUNE) list.push([next, MAX_RUNE]);
  return list.map(([lo, hi]) => (lo === hi ? classText(lo) : `${classText(lo)}-${classText(hi)}`)).join('');
}

// The JavaScript property escape for a Go \p name, or a parse error in Go's words. Go names a general
// category (L, Lu), a script (Greek, Han) or a property (White_Space); JavaScript wants the script and
// category kinds spelled out, so each spelling is tried.
function propertyText(p, negated, name, fragment) {
  if (name === 'Any') return negated ? '[^\\s\\S]' : '[\\s\\S]';
  const sign = negated ? 'P' : 'p';
  for (const candidate of [name, `Script=${name}`, `General_Category=${name}`]) {
    try {
      RegExp(`\\${sign}{${candidate}}`, 'u');
      return `\\${sign}{${candidate}}`;
    } catch { /* not this spelling */ }
  }
  return parseError(p, 'invalid character class range', fragment);
}

// A \p or \P at the head (the backslash consumed), as JavaScript text; inside a class the "Any" class
// is its ranges instead of a bracketed class.
function unicodeClass(p, negated, inClass) {
  const start = p.i - 2;
  let name;
  if (p.s[p.i] === '{') {
    const close = p.s.indexOf('}', p.i);
    if (close < 0) parseError(p, 'invalid character class range', p.s.slice(start));
    name = p.s.slice(p.i + 1, close);
    p.i = close + 1;
    if (name.startsWith('^')) {
      negated = !negated;
      name = name.slice(1);
    }
  } else if (p.i < p.s.length) {
    name = String.fromCodePoint(p.s.codePointAt(p.i));
    p.i += name.length;
  } else {
    parseError(p, 'invalid character class range', p.s.slice(start));
  }
  if (inClass && name === 'Any') return rangesText([[0, MAX_RUNE]], negated);
  return propertyText(p, negated, name, p.s.slice(start, p.i));
}

// \xHH or \x{...} at the head (the \x consumed): its code point.
function hexEscape(p) {
  const start = p.i - 2;
  if (p.s[p.i] === '{') {
    const close = p.s.indexOf('}', p.i);
    const digits = close < 0 ? '' : p.s.slice(p.i + 1, close);
    if (!/^[0-9a-fA-F]+$/.test(digits)) {
      parseError(p, 'invalid escape sequence', p.s.slice(start, close < 0 ? undefined : close + 1));
    }
    p.i = close + 1;
    const cp = parseInt(digits, 16);
    if (cp > MAX_RUNE || (cp >= 0xd800 && cp <= 0xdfff)) {
      parseError(p, 'invalid escape sequence', p.s.slice(start, p.i));
    }
    return cp;
  }
  const digits = p.s.slice(p.i, p.i + 2);
  if (!/^[0-9a-fA-F]{2}$/.test(digits)) parseError(p, 'invalid escape sequence', p.s.slice(start, p.i + digits.length));
  p.i += 2;
  return parseInt(digits, 16);
}

// An escape's single code point where it has one (simple, hex, octal, escaped punctuation), else null
// with the head unmoved for the caller to refuse in its own words.
function escapedChar(p) {
  const ch = String.fromCodePoint(p.s.codePointAt(p.i));
  if (Object.hasOwn(SIMPLE, ch)) { p.i += 1; return SIMPLE[ch]; }
  if (ch === 'x') { p.i += 1; return hexEscape(p); }
  if (ch >= '0' && ch <= '7') {
    const digits = /^[0-7]{1,3}/.exec(p.s.slice(p.i))[0];
    const cp = parseInt(digits, 8);
    if (cp > 255) parseError(p, 'invalid escape sequence', `\\${digits}`);
    p.i += digits.length;
    return cp;
  }
  if (!/[\p{L}\p{Nd}]/u.test(ch)) { p.i += ch.length; return ch.codePointAt(0); }
  return null;
}

// \Q..\E at the head (the \Q consumed): the quoted text as literals.
function quotedText(p) {
  const end = p.s.indexOf('\\E', p.i);
  const text = end < 0 ? p.s.slice(p.i) : p.s.slice(p.i, end);
  p.i = end < 0 ? p.s.length : end + 2;
  return [...text].map((ch) => literalText(ch.codePointAt(0))).join('') || '(?:)';
}

// A backslash escape outside a class, as JavaScript text (the backslash consumed).
export function escapeAtom(p) {
  if (p.i >= p.s.length) parseError(p, 'trailing backslash at end of expression', '');
  const ch = p.s[p.i];
  if (ch === 'Q') { p.i += 1; return quotedText(p); }
  if (ch === 'p' || ch === 'P') { p.i += 1; return unicodeClass(p, ch === 'P', false); }
  if ('dsw'.includes(ch)) { p.i += 1; return `[${rangesText(PERL[ch], false)}]`; }
  if ('DSW'.includes(ch)) { p.i += 1; return `[^${rangesText(PERL[ch.toLowerCase()], false)}]`; }
  if (ch === 'A') { p.i += 1; return '(?:(?<![\\s\\S]))'; }
  if (ch === 'z') { p.i += 1; return '(?:(?![\\s\\S]))'; }
  if (ch === 'b' || ch === 'B') { p.i += 1; return `(?:\\${ch})`; }
  const cp = escapedChar(p);
  if (cp === null) parseError(p, 'invalid escape sequence', `\\${String.fromCodePoint(p.s.codePointAt(p.i))}`);
  return literalText(cp);
}

// One class element: {text, raw} for a class of its own (\d, [:alpha:], \p{..}), or {cp, raw} for a
// single character that may be a range end.
function classElement(p) {
  const start = p.i;
  if (p.s.startsWith('[:', p.i)) {
    const match = /^\[:(\^?)([a-z]+):\]/.exec(p.s.slice(p.i));
    if (match) {
      p.i += match[0].length;
      if (!Object.hasOwn(POSIX, match[2])) parseError(p, 'invalid character class range', match[0]);
      return { text: rangesText(POSIX[match[2]], match[1] === '^'), raw: match[0] };
    }
  }
  const ch = String.fromCodePoint(p.s.codePointAt(p.i));
  if (ch === '[' && p.s[p.i + 1] !== ']' && !p.s.startsWith('[:', p.i)) {
    const text = parseClass(p);
    return { text, raw: p.s.slice(start, p.i) };
  }
  if (ch !== '\\') {
    p.i += ch.length;
    return { cp: ch.codePointAt(0), raw: ch };
  }
  p.i += 1;
  if (p.i >= p.s.length) parseError(p, 'trailing backslash at end of expression', '');
  const esc = p.s[p.i];
  if ('dswDSW'.includes(esc)) {
    p.i += 1;
    return { text: rangesText(PERL[esc.toLowerCase()], esc === esc.toUpperCase()), raw: p.s.slice(start, p.i) };
  }
  if (esc === 'p' || esc === 'P') {
    p.i += 1;
    return { text: unicodeClass(p, esc === 'P', true), raw: p.s.slice(start, p.i) };
  }
  if (esc === 'b') { p.i += 1; return { cp: 8, raw: '\\b' }; }
  const cp = escapedChar(p);
  if (cp === null) parseError(p, 'invalid escape sequence', `\\${String.fromCodePoint(p.s.codePointAt(p.i))}`);
  return { cp, raw: String.fromCodePoint(cp) };
}

// One union of class elements, to the closing ] or an && intersection (neither consumed). A ] first
// (after an optional ^, handled by the caller) is a literal.
function parseClassUnion(p, start) {
  let body = '';
  let first = true;
  let items = 0;
  for (;;) {
    if (p.i >= p.s.length) parseError(p, 'missing closing ]', p.s.slice(start));
    if (p.s[p.i] === ']' && !first) return body;
    if (items > 0 && p.s.startsWith('&&[', p.i)) return body;
    first = false;
    const lo = classElement(p);
    const isRange = p.s[p.i] === '-' && p.i + 1 < p.s.length && p.s[p.i + 1] !== ']';
    if (!isRange) {
      body += lo.text ?? classText(lo.cp);
    } else {
      p.i += 1;
      const hi = classElement(p);
      if (lo.cp === undefined || hi.cp === undefined || lo.cp > hi.cp) {
        parseError(p, 'invalid character class range', `${lo.raw}-${hi.raw}`);
      }
      body += `${classText(lo.cp)}-${classText(hi.cp)}`;
    }
    items += 1;
  }
}

// A [...] class at the head, as JavaScript v-flag text: a union, or unions intersected with &&
// ([a-z&&[^c]]), the whole negated when it opens [^.
export function parseClass(p) {
  const start = p.i;
  const root = p.classDepth ? p.classStart : start;
  p.classDepth = (p.classDepth ?? 0) + 1;
  p.classStart = root;
  p.i += 1;
  const negated = p.s[p.i] === '^';
  if (negated) p.i += 1;
  const operands = [`[${parseClassUnion(p, root)}]`];
  while (p.s.startsWith('&&[', p.i)) {
    p.i += 2;
    operands.push(parseClass(p));
  }
  if (p.s[p.i] !== ']') parseError(p, 'missing closing ]', p.s.slice(root));
  p.i += 1;
  p.classDepth -= 1;
  if (operands.length === 1) {
    const body = operands[0].slice(1, -1);
    if (body === '') return negated ? '[\\s\\S]' : '[^\\s\\S]';
    return `[${negated ? '^' : ''}${body}]`;
  }
  const both = `[${operands.join('&&')}]`;
  return negated ? `[^${both}]` : both;
}
