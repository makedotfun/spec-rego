// L073-re2: character classes (Go's parseClass and its helpers): `[a-z]`, `[^...]`, POSIX `[[:alpha:]]`, Perl
// `\d \s \w`, Unicode `\pL` and `\p{Greek}`, each also negated, each folded under `(?i)`.
//
// A class is {ranges, items, neg}. `ranges` is Go's list of code point pairs lo, hi, built with Go's arithmetic
// (folding a range adds the orbit of each of its characters; a negated Perl or POSIX class adds the complement of
// its folded ranges). `items` holds the Unicode sets, each {test, neg, fold}: Go would copy the set's table into the
// ranges, this engine asks its own Unicode data instead (re2/unicode.js). A folded set holds a character when it
// holds any member of the character's orbit, which is Go's table together with its fold table (only the sets Go has a
// fold table for are folded). `neg` is `[^...]`.
//
// Follows Go's regexp/syntax (parse.go, perl_groups.go): Copyright 2011 The Go Authors. All rights reserved. Use of
// this source code is governed by a BSD-style license, reproduced at the end of error.js.

import { ERR, fail, widthOf } from './error.js';
import { parseEscape } from './escape.js';
import { MAX_FOLD, MAX_RUNE, orbitOf, unicodeSet } from './unicode.js';

const MIN_FOLD = 0x41;
const DIGIT = [0x30, 0x39];
const WORD = [0x30, 0x39, 0x41, 0x5a, 0x5f, 0x5f, 0x61, 0x7a];
const PERL = new Map([['d', DIGIT], ['s', [9, 10, 12, 13, 32, 32]], ['w', WORD]]);
const POSIX = new Map([
  ['alnum', [0x30, 0x39, 0x41, 0x5a, 0x61, 0x7a]],
  ['alpha', [0x41, 0x5a, 0x61, 0x7a]],
  ['ascii', [0, 0x7f]],
  ['blank', [9, 9, 32, 32]],
  ['cntrl', [0, 0x1f, 0x7f, 0x7f]],
  ['digit', DIGIT],
  ['graph', [0x21, 0x7e]],
  ['lower', [0x61, 0x7a]],
  ['print', [0x20, 0x7e]],
  ['punct', [0x21, 0x2f, 0x3a, 0x40, 0x5b, 0x60, 0x7b, 0x7e]],
  ['space', [9, 13, 32, 32]],
  ['upper', [0x41, 0x5a]],
  ['word', WORD],
  ['xdigit', [0x30, 0x39, 0x41, 0x46, 0x61, 0x66]],
]);

/** Go's cleanClass: the pairs sorted, overlapping and touching ones merged. */
function cleanRanges(ranges) {
  const pairs = [];
  for (let i = 0; i < ranges.length; i += 2) pairs.push([ranges[i], ranges[i + 1]]);
  pairs.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out = [];
  for (const [lo, hi] of pairs) {
    const last = out.length - 1;
    if (last > 0 && lo <= out[last] + 1) out[last] = Math.max(out[last], hi);
    else out.push(lo, hi);
  }
  return out;
}

/** The complement of clean ranges within all code points. */
function complement(ranges) {
  const out = [];
  let nextLo = 0;
  for (let i = 0; i < ranges.length; i += 2) {
    if (nextLo <= ranges[i] - 1) out.push(nextLo, ranges[i] - 1);
    nextLo = ranges[i + 1] + 1;
  }
  if (nextLo <= MAX_RUNE) out.push(nextLo, MAX_RUNE);
  return out;
}

/** Go's appendFoldedRange: lo-hi and the orbit of each of its characters that can fold. */
function addFolded(out, lo, hi) {
  if ((lo <= MIN_FOLD && hi >= MAX_FOLD) || hi < MIN_FOLD || lo > MAX_FOLD) {
    out.push(lo, hi);
    return;
  }
  if (lo < MIN_FOLD) out.push(lo, MIN_FOLD - 1);
  if (hi > MAX_FOLD) out.push(MAX_FOLD + 1, hi);
  const [from, to] = [Math.max(lo, MIN_FOLD), Math.min(hi, MAX_FOLD)];
  out.push(from, to);
  for (let cp = from; cp <= to; cp += 1) {
    const orbit = orbitOf(cp);
    if (orbit.length > 1) for (const member of orbit) out.push(member, member);
  }
}

/** Go's appendGroup: a Perl or POSIX class into the class, folded under `(?i)`, its complement when negated. */
function addGroup(p, cls, group, negated) {
  let ranges = group;
  if (p.fold) {
    const folded = [];
    for (let i = 0; i < group.length; i += 2) addFolded(folded, group[i], group[i + 1]);
    ranges = cleanRanges(folded);
  }
  cls.ranges.push(...(negated ? complement(ranges) : ranges));
}

/** `[:name:]` or `[:^name:]` at `t`: the index behind it, or -1 when there is none. An unknown name is an error. */
function namedClass(p, cls, t) {
  const s = p.s;
  if (t + 2 >= s.length || s[t] !== '[' || s[t + 1] !== ':') return -1;
  const end = s.indexOf(':]', t + 2);
  if (end < 0) return -1;
  const inner = s.slice(t + 2, end);
  const negated = inner.startsWith('^');
  const group = POSIX.get(negated ? inner.slice(1) : inner);
  if (group === undefined) fail(ERR.charRange, s.slice(t, end + 2));
  addGroup(p, cls, group, negated);
  return end + 2;
}

/** `\pL`, `\p{Greek}`, `\P...`, `\p{^...}` at `t`: the index behind it, or -1. An unknown name is an error. */
function unicodeClass(p, cls, t) {
  const s = p.s;
  if (s[t] !== '\\' || (s[t + 1] !== 'p' && s[t + 1] !== 'P')) return -1;
  let negated = s[t + 1] === 'P';
  let next = t + 2;
  if (next >= s.length) fail(ERR.charRange, s.slice(t));
  let name;
  if (s[next] === '{') {
    const end = s.indexOf('}', t);
    if (end < 0) fail(ERR.charRange, s.slice(t));
    name = s.slice(t + 3, end);
    next = end + 1;
  } else {
    next += widthOf(s.codePointAt(next));
    name = s.slice(t + 2, next);
  }
  if (name.startsWith('^')) {
    negated = !negated;
    name = name.slice(1);
  }
  const set = unicodeSet(name);
  if (set === undefined) fail(ERR.charRange, s.slice(t, next));
  cls.items.push({ test: set.test, neg: negated !== set.negated, fold: p.fold && set.folds });
  return next;
}

/** `\d \D \s \S \w \W` at `t`: the index behind it, or -1. */
function perlClass(p, cls, t) {
  const s = p.s;
  const letter = s[t + 1];
  if (s[t] !== '\\' || letter === undefined) return -1;
  const group = PERL.get(letter.toLowerCase());
  if (group === undefined || letter.length !== 1 || letter > 'z') return -1;
  addGroup(p, cls, group, letter < 'a');
  return t + 2;
}

/** A class escape outside brackets (`\pL`, `\d`): {cls, next}, or undefined when the escape is no class. */
export function escapeClass(p, t) {
  const cls = { ranges: [], items: [], neg: false };
  let next = unicodeClass(p, cls, t);
  if (next < 0) next = perlClass(p, cls, t);
  if (next < 0) return undefined;
  cls.ranges = cleanRanges(cls.ranges);
  return { cls, next };
}

/** One character of a class, escaped or not: {rune, next}. The pattern ending here misses its bracket. */
function classChar(s, t, start) {
  if (t >= s.length) fail(ERR.missingBracket, s.slice(start));
  if (s[t] === '\\') return parseEscape(s, t);
  const rune = s.codePointAt(t);
  return { rune, next: t + widthOf(rune) };
}

/** One member of a class at `t` (a named, Unicode or Perl class, a character, a range): the index behind it. */
function classMember(p, cls, t, start) {
  const s = p.s;
  for (const kind of [namedClass, unicodeClass, perlClass]) {
    const next = kind(p, cls, t);
    if (next >= 0) return next;
  }
  const lo = classChar(s, t, start);
  let hi = lo;
  if (lo.next + 1 < s.length && s[lo.next] === '-' && s[lo.next + 1] !== ']') {
    hi = classChar(s, lo.next + 1, start);
    if (hi.rune < lo.rune) fail(ERR.charRange, s.slice(t, hi.next));
  }
  if (p.fold) addFolded(cls.ranges, lo.rune, hi.rune);
  else cls.ranges.push(lo.rune, hi.rune);
  return hi.next;
}

/** The bracketed class at `start` (a `[`) of the parser's pattern: {cls, next}. `]` and `-` may come first. */
export function parseClass(p, start) {
  const s = p.s;
  const cls = { ranges: [], items: [], neg: s[start + 1] === '^' };
  let t = start + (cls.neg ? 2 : 1);
  let first = true;
  while (t >= s.length || s[t] !== ']' || first) {
    first = false;
    t = classMember(p, cls, t, start);
  }
  cls.ranges = cleanRanges(cls.ranges);
  return { cls, next: t + 1 };
}

/** Whether clean ranges hold the code point. */
function inRanges(ranges, cp) {
  let [lo, hi] = [0, ranges.length / 2 - 1];
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp > ranges[2 * mid + 1]) lo = mid + 1;
    else if (cp < ranges[2 * mid]) hi = mid - 1;
    else return true;
  }
  return false;
}

/** Whether a Unicode set of a class holds the code point. */
function inItem(item, cp) {
  const held = item.fold ? orbitOf(cp).some(item.test) : item.test(cp);
  return held !== item.neg;
}

/** The test of a class: code point -> whether the class matches it. */
export function classTest(cls) {
  const { ranges, items, neg } = cls;
  if (items.length === 0) return (cp) => inRanges(ranges, cp) !== neg;
  return (cp) => (inRanges(ranges, cp) || items.some((item) => inItem(item, cp))) !== neg;
}
