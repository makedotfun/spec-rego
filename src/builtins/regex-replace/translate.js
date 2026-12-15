// L076-regex-replace: the RE2-to-JavaScript translation of regex.replace's pattern (see
// ../regex-replace.js); character classes and escapes are in ./classes.js. Capturing groups stay
// capturing, in source order, and their names (or null) are collected on the parser for $name
// expansion in the replacement.

import { fail, literalAtom, parseClass, parseEscape } from './classes.js';

// The flags a (?...)  sets or clears. `p.i` is at the first flag character; returns the scoped flags, or
// null when the construct is a bare (?flags) directive, already applied to `flags` in place.
function parseFlags(p, flags) {
  const start = p.i - 2;
  let clearing = false;
  const next = { ...flags };
  for (;;) {
    const ch = p.s[p.i];
    if (ch === ')' || ch === ':') {
      p.i += 1;
      if (ch === ')') { Object.assign(flags, next); return null; }
      return next;
    }
    if (ch === '-' && !clearing) { clearing = true; p.i += 1; continue; }
    if (ch === undefined || !'imsUx'.includes(ch)) {
      fail('invalid or unsupported Perl syntax', p.s.slice(start, p.i + 1));
    }
    next[ch] = !clearing;
    p.i += 1;
  }
}

// A (...) group at the parser's head: an atom, or null for a bare (?flags) directive.
function parseGroup(p, flags) {
  const start = p.i;
  p.i += 1;
  let inner = { ...flags };
  let capture = true;
  let name = null;
  if (p.s[p.i] === '?') {
    const kind = p.s[p.i + 1];
    if (kind === ':') {
      capture = false;
      p.i += 2;
    } else if ((kind === 'P' && p.s[p.i + 2] === '<') || kind === '<') {
      const nameStart = p.i + (kind === 'P' ? 3 : 2);
      const end = p.s.indexOf('>', nameStart);
      if (end < 0 || !/^[A-Za-z0-9_]+$/.test(p.s.slice(nameStart, end))) {
        fail('invalid named capture group', p.s.slice(start, end < 0 ? undefined : end + 1));
      }
      name = p.s.slice(nameStart, end);
      p.i = end + 1;
    } else if (kind !== undefined && 'imsUx-'.includes(kind)) {
      p.i += 1;
      const scoped = parseFlags(p, flags);
      if (scoped === null) return null;
      capture = false;
      inner = scoped;
    } else {
      fail('invalid or unsupported Perl syntax', p.s.slice(start, p.i + 2));
    }
  }
  const slot = capture ? p.names.push(name) - 1 : -1;
  const body = parseAlt(p, inner);
  if (p.s[p.i] !== ')') fail('missing closing )', p.s.slice(start));
  p.i += 1;
  void slot;
  return { js: capture ? `(${body})` : `(?:${body})`, zero: false };
}

// One atom at the parser's head, as a list; null for a bare (?flags) directive.
function parseAtom(p, flags) {
  const ch = p.s[p.i];
  if (ch === '(') {
    const group = parseGroup(p, flags);
    return group === null ? null : [group];
  }
  if (ch === '[') return [parseClass(p, flags)];
  if (ch === '\\') return parseEscape(p, flags);
  if (ch === '.') { p.i += 1; return [{ js: flags.s ? '[\\s\\S]' : '[^\\n]', zero: false }]; }
  if (ch === '^') { p.i += 1; return [{ js: flags.m ? '(?:^|(?<=\\n))' : '^', zero: true }]; }
  if (ch === '$') { p.i += 1; return [{ js: flags.m ? '(?:$|(?=\\n))' : '(?![\\s\\S])', zero: true }]; }
  const lit = String.fromCodePoint(p.s.codePointAt(p.i));
  p.i += lit.length;
  return [literalAtom(lit, flags)];
}

// A {n}, {n,} or {n,m} at the parser's head as {text}, or null when the { opens no repetition and is a
// literal, as in Go. A well-formed shape with impossible counts is Go's error.
function repeatBrace(p) {
  const match = /^\{(\d+)(,(\d*))?\}/.exec(p.s.slice(p.i));
  if (!match) return null;
  const min = Number(match[1]);
  const max = match[2] === undefined ? min : match[3] === '' ? Infinity : Number(match[3]);
  if (min > 1000 || (max !== Infinity && max > 1000) || min > max) fail('invalid repeat count', match[0]);
  return { text: match[0] };
}

// Whitespace and # comments the x flag ignores, between atoms.
function skipFreeSpace(p, flags) {
  if (!flags.x) return;
  for (;;) {
    while (p.i < p.s.length && ' \t\n\f\r\v'.includes(p.s[p.i])) p.i += 1;
    if (p.s[p.i] !== '#') return;
    while (p.i < p.s.length && p.s[p.i] !== '\n') p.i += 1;
  }
}

// A repetition operator at the parser's head, with its lazy marker resolved against the U flag, or null.
function readQuantifier(p, flags) {
  const ch = p.s[p.i];
  let text;
  if (ch !== undefined && '*+?'.includes(ch)) {
    text = ch;
    p.i += 1;
  } else if (ch === '{' && repeatBrace(p)) {
    text = repeatBrace(p).text;
    p.i += text.length;
  } else {
    return null;
  }
  let lazy = flags.U;
  if (p.s[p.i] === '?') { lazy = !lazy; p.i += 1; }
  return lazy ? `${text}?` : text;
}

// A run of atoms, each with its repetition, to the next |, ) or the end of the segment.
function parseConcat(p, flags) {
  let out = '';
  for (;;) {
    skipFreeSpace(p, flags);
    if (p.i >= p.s.length || p.s[p.i] === '|' || p.s[p.i] === ')') return out;
    const ch = p.s[p.i];
    if ('*+?'.includes(ch) || (ch === '{' && repeatBrace(p))) {
      fail('missing argument to repetition operator', ch === '{' ? repeatBrace(p).text : ch);
    }
    const atoms = parseAtom(p, flags);
    if (atoms === null) continue; // a (?flags) directive, already applied to flags
    out += atoms.slice(0, -1).map((a) => a.js).join('');
    let atom = atoms[atoms.length - 1];
    skipFreeSpace(p, flags);
    const quantifier = readQuantifier(p, flags);
    if (quantifier) {
      if (atom.zero) atom = { js: `(?:${atom.js})`, zero: false };
      out += atom.js + quantifier;
      const next = p.s[p.i];
      if (next !== undefined && ('*+?'.includes(next) || (next === '{' && repeatBrace(p)))) {
        fail('invalid nested repetition operator', quantifier.replace('?', '') + next);
      }
    } else {
      out += atom.js;
    }
  }
}

// Alternation: branches separated by |. A (?flags) directive in one branch governs the rest of the
// enclosing group, later branches included, as in Go, so the branches share one flags object.
function parseAlt(p, flags) {
  const branches = [parseConcat(p, flags)];
  while (p.s[p.i] === '|') {
    p.i += 1;
    branches.push(parseConcat(p, flags));
  }
  return branches.join('|');
}

// The pattern, translated. A stray ) is Go's error.
export function translatePattern(segment) {
  const p = { s: segment, i: 0, names: [] };
  const flags = { i: false, m: false, s: false, U: false, x: false };
  const body = parseAlt(p, flags);
  if (p.i < segment.length) fail('unexpected )', segment.slice(p.i));
  return { source: body, names: p.names };
}

