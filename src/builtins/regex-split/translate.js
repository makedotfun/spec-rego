// L075-regex-split: the structural half of the RE2-to-JavaScript translation (see ../regex-split.js):
// groups, flag directives and scoping, quantifiers, and alternation.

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
  if (p.s[p.i] !== '?') return `(${parseAlt(p, flags, jsI, start)})`;
  const head = p.s.slice(p.i + 1, p.i + 3);
  if (head.startsWith(':')) { p.i += 2; return `(?:${parseAlt(p, flags, jsI, start)})`; }
  const named = /^\?(?:P<|<)([^>]*)>/.exec(p.s.slice(p.i));
  if (named || head.startsWith('P<') || head.startsWith('<')) {
    if (!named || !/^[\p{L}\p{N}_]+$/u.test(named[1])) {
      const close = p.s.indexOf('>', p.i);
      parseError(p, 'invalid named capture', p.s.slice(start, close < 0 ? undefined : close + 1));
    }
    p.i += named[0].length;
    p.groups += 1;
    return `(?<g${p.groups}>${parseAlt(p, flags, jsI, start)})`;
  }
  const flagHead = /^\?([imsU]*)(?:-([imsU]*))?([:)])/.exec(p.s.slice(p.i));
  if (!flagHead || (flagHead[1] === '' && !flagHead[2])) {
    parseError(p, 'invalid or unsupported Perl syntax', p.s.slice(start, start + 3));
  }
  p.i += flagHead[0].length;
  const scoped = applyFlags(flags, flagHead[1], flagHead[2] ?? '');
  if (flagHead[3] === ')') return { directive: scoped };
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

// A sequence of atoms to the next |, ) or the end. flags.i is the JavaScript i state (jsI) on entry;
// a flag directive re-reads the remainder under its flags, wrapping it in a modifier group when its i
// differs. Returns {text, flags} with the flags the next alternative starts under.
function parseSeq(p, flags, jsI) {
  let text = '';
  while (p.i < p.s.length && p.s[p.i] !== '|' && p.s[p.i] !== ')') {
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
    const quantStart = p.i;
    const quantifier = parseQuantifier(p, flags);
    text += atom + (quantifier ?? '');
    if (quantifier !== null && parseQuantifier(p, flags) !== null) {
      parseError(p, 'invalid nested repetition operator', p.s.slice(quantStart, p.i));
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

// The compiled pattern, or a builtin error in Go's words for a malformed one.
export function compilePattern(name, pattern) {
  const p = { name, s: pattern, i: 0, groups: 0 };
  const text = parseAlt(p, { i: false, m: false, s: false, U: false }, false, null);
  if (p.i < p.s.length) parseError(p, 'unexpected )', p.s);
  try {
    return RegExp(text, 'gu');
  } catch {
    return parseError(p, 'invalid character class range', p.s);
  }
}
