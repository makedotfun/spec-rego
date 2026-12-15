// L073-re2: the structural half of the RE2-to-JavaScript translation (see ../re2.js): groups, flag
// directives and scoping (i, m, s, U, x), quantifiers, and alternation. JavaScript's RegExp in v mode
// matches leftmost-first as RE2 does; the i flag alone is left to JavaScript, scoped with modifier
// groups, while m, s, U and x are applied as the pattern is read.

import { escapeAtom, literalText, parseClass, parseError } from './classes.js';

// The flag set after applying a (?flags) or (?flags-flags) head.
function applyFlags(flags, set, clear) {
  const next = { ...flags };
  for (const flag of set) next[flag] = true;
  for (const flag of clear) next[flag] = false;
  return next;
}

// A group at the head: a capture, (?:..), (?P<name>..), (?<name>..) or (?flags:..). A bare (?flags)
// directive is not a group: it returns {directive: flags} for the sequence to apply to its remainder.
function parseGroup(p, flags, jsI) {
  const start = p.i;
  p.i += 1;
  if (p.s[p.i] !== '?') {
    p.groupNames.push(null);
    return `(${parseAlt(p, flags, jsI, start)})`;
  }
  if (p.s[p.i + 1] === ':') { p.i += 2; return `(?:${parseAlt(p, flags, jsI, start)})`; }
  if (p.s.startsWith('?<=', p.i) || p.s.startsWith('?<!', p.i)) {
    parseError(p, 'invalid or unsupported Perl syntax', p.s.slice(start, start + 4));
  }
  const named = /^\?(?:P<|<)([^>]*)>/.exec(p.s.slice(p.i));
  if (named || p.s.startsWith('?P<', p.i) || p.s.startsWith('?<', p.i)) {
    if (!named || !/^[\p{L}\p{Nd}_]+$/u.test(named[1])) {
      const close = p.s.indexOf('>', p.i);
      parseError(p, 'invalid named capture group', p.s.slice(start, close < 0 ? undefined : close + 1));
    }
    p.i += named[0].length;
    p.groupNames.push(named[1]);
    return `(?<g${p.groupNames.length}>${parseAlt(p, flags, jsI, start)})`;
  }
  let j = p.i + 1;
  while (j < p.s.length && 'imsUx'.includes(p.s[j])) j += 1;
  const set = p.s.slice(p.i + 1, j);
  let clear = '';
  if (p.s[j] === '-') {
    const k = j + 1;
    j = k;
    while (j < p.s.length && 'imsUx'.includes(p.s[j])) j += 1;
    clear = p.s.slice(k, j);
  }
  if ((p.s[j] !== ':' && p.s[j] !== ')') || (set === '' && clear === '')) {
    const extra = p.s[p.i + 1] === 'P' && j === p.i + 1 ? 1 : 0;
    parseError(p, 'invalid or unsupported Perl syntax', p.s.slice(start, Math.min(p.s.length, j + 1 + extra)));
  }
  const scoped = applyFlags(flags, set, clear);
  const directive = p.s[j] === ')';
  p.i = j + 1;
  if (directive) return { directive: scoped };
  return `(?:${parseAlt(p, scoped, jsI, start)})`;
}

// One atom at the head (not a quantifier, |, ) or a flag directive), as JavaScript text.
function parseAtom(p, flags, jsI) {
  const ch = String.fromCodePoint(p.s.codePointAt(p.i));
  if (ch === '(') return parseGroup(p, flags, jsI);
  if (ch === '[') return parseClass(p);
  if (ch === '.') { p.i += 1; return flags.s ? '[\\s\\S]' : '[^\\n]'; }
  if (ch === '^') { p.i += 1; return flags.m ? '(?:(?<![\\s\\S])|(?<=\\n))' : '(?:(?<![\\s\\S]))'; }
  if (ch === '$') { p.i += 1; return flags.m ? '(?:(?![\\s\\S])|(?=\\n))' : '(?:(?![\\s\\S]))'; }
  if (ch === '\\') { p.i += 1; return escapeAtom(p); }
  p.i += ch.length;
  return literalText(ch.codePointAt(0));
}

// A counted repetition {n}, {n,} or {n,m} at the head as its text, or null when the { is a literal.
function countedRepeat(p) {
  const match = /^\{(\d+)(?:,(\d*))?\}/.exec(p.s.slice(p.i));
  if (!match) return null;
  const min = Number(match[1]);
  const max = match[2] === undefined ? min : match[2] === '' ? Infinity : Number(match[2]);
  if (min > 1000 || (max !== Infinity && max > 1000) || min > max) parseError(p, 'invalid repeat count', match[0]);
  p.i += match[0].length;
  return match[0];
}

// The quantifier at the head (*, +, ? or counted) as its text, or null; U swaps its greediness.
function parseQuantifier(p, flags) {
  const ch = p.s[p.i];
  let text = null;
  if (ch !== undefined && '*+?'.includes(ch)) { text = ch; p.i += 1; }
  else if (ch === '{') text = countedRepeat(p);
  if (text === null) return null;
  const lazy = p.s[p.i] === '?';
  if (lazy) p.i += 1;
  return text + (lazy !== flags.U ? '?' : '');
}

// Whitespace and # comments the x flag ignores, between atoms (never inside a class).
function skipFreeSpace(p, flags) {
  if (!flags.x) return;
  for (;;) {
    while (p.i < p.s.length && ' \t\n\f\r\v'.includes(p.s[p.i])) p.i += 1;
    if (p.s[p.i] !== '#') return;
    while (p.i < p.s.length && p.s[p.i] !== '\n') p.i += 1;
  }
}

// A sequence of atoms to the next |, ) or the end. flags.i is the JavaScript i state (jsI) on entry;
// a flag directive re-reads the remainder under its flags, wrapping it in a modifier group when its i
// differs. Returns {text, flags} with the flags the next alternative starts under.
function parseSeq(p, flags, jsI) {
  let text = '';
  for (;;) {
    skipFreeSpace(p, flags);
    if (p.i >= p.s.length || p.s[p.i] === '|' || p.s[p.i] === ')') break;
    if ('*+?'.includes(p.s[p.i]) || (p.s[p.i] === '{' && /^\{\d+(?:,\d*)?\}/.test(p.s.slice(p.i)))) {
      const counted = /^\{\d+(?:,\d*)?\}/.exec(p.s.slice(p.i));
      parseError(p, 'missing argument to repetition operator', counted ? counted[0] : p.s[p.i]);
    }
    const atom = parseAtom(p, flags, jsI);
    if (typeof atom !== 'string') {
      const rest = parseSeq(p, atom.directive, atom.directive.i);
      const wrapped = atom.directive.i === jsI ? rest.text : `(?${atom.directive.i ? 'i' : '-i'}:${rest.text})`;
      return { text: text + wrapped, flags: rest.flags };
    }
    skipFreeSpace(p, flags);
    const quantStart = p.i;
    const quantifier = parseQuantifier(p, flags);
    const written = p.s.slice(quantStart, p.i);
    text += atom + (quantifier ?? '');
    const again = p.s[p.i];
    if (quantifier !== null && again !== undefined &&
        ('*+?'.includes(again) || (again === '{' && /^\{\d+(?:,\d*)?\}/.test(p.s.slice(p.i))))) {
      const counted = /^\{\d+(?:,\d*)?\}/.exec(p.s.slice(p.i));
      parseError(p, 'invalid nested repetition operator', written + (counted ? counted[0] : again));
    }
  }
  return { text, flags };
}

// Alternatives to the closing ) of the group at groupStart (or the end at the top level, groupStart
// null). A directive in one alternative carries its flags into the next, as RE2's scope is the group.
function parseAlt(p, flags, jsI, groupStart) {
  let current = flags;
  const alternatives = [];
  for (;;) {
    const seq = parseSeq(p, current, current.i);
    alternatives.push(current.i === jsI ? seq.text : `(?${current.i ? 'i' : '-i'}:${seq.text})`);
    current = seq.flags;
    if (p.s[p.i] === '|') { p.i += 1; continue; }
    break;
  }
  if (groupStart !== null) {
    if (p.s[p.i] !== ')') parseError(p, 'missing closing )', p.s.slice(groupStart));
    p.i += 1;
  }
  return alternatives.join('|');
}

// The compiled pattern as a JavaScript RegExp (v mode, for code points and class set notation) with
// its capture group names (null where unnamed), or a RegoError in Go's words for a malformed pattern.
export function compilePattern(pattern) {
  const p = { s: pattern, i: 0, groupNames: [] };
  let text;
  try {
    text = parseAlt(p, { i: false, m: false, s: false, U: false, x: false }, false, null);
  } catch (err) {
    if (err instanceof RangeError) parseError(p, 'expression nests too deeply', pattern);
    throw err;
  }
  if (p.i < p.s.length) parseError(p, 'unexpected )', p.s.slice(p.i));
  try {
    return { regex: RegExp(text, 'gv'), groupNames: p.groupNames };
  } catch {
    return parseError(p, 'invalid character class range', pattern);
  }
}
