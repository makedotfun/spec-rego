// L073. Go 1.27.4 and the runtime both use Unicode 17. Only fixed, whitelisted single-code-point
// properties are delegated to JS. In particular \w, POSIX classes and word boundaries are ASCII.
// Names and folding follow Go regexp/syntax/parse.go and unicode/letter.go (The Go Authors, BSD-3-Clause).
// Adapted from Go (BSD-3-Clause, Copyright The Go Authors).

import { categories, scripts, aliases, exceptions } from './data.js';

const special = new Map();
for (const cycle of exceptions) for (const ch of cycle) special.set(ch, cycle);

function orbit(ch) {
  if (special.has(ch)) return special.get(ch);
  let other = ch.toLowerCase();
  if (other === ch) other = ch.toUpperCase();
  if (other === ch || other.length !== String.fromCodePoint(other.codePointAt(0)).length) return ch;
  return ch + other;
}

function folded(test) {
  return ch => {
    if (test(ch)) return true;
    for (const c of orbit(ch)) if (c !== ch && test(c)) return true;
    return false;
  };
}

export function literalKey(ch, fold) {
  if (!fold) return ch;
  const variants = [...orbit(ch)];
  return String.fromCodePoint(Math.min(...variants.map(c => c.codePointAt(0))));
}

export function literal(ch, fold) {
  if (!fold) return c => ch === c;
  const variants = orbit(ch);
  return c => variants.includes(c);
}

export const digit = c => c >= '0' && c <= '9';
const upper = c => c >= 'A' && c <= 'Z';
const lower = c => c >= 'a' && c <= 'z';
const alpha = c => lower(c) || upper(c);
const alnum = c => alpha(c) || digit(c);
export const word = c => alnum(c) || c === '_';
const graph = c => c >= '!' && c <= '~';
const blank = c => c === ' ' || c === '\t';
export const hex = c => digit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');

const posix = new Map(Object.entries({
  alnum, alpha, blank, digit, upper, lower, graph, word, xdigit: hex,
  ascii: c => c <= '\x7f',
  cntrl: c => c < ' ' || c === '\x7f',
  print: c => c === ' ' || graph(c),
  punct: c => graph(c) && !alnum(c),
  space: c => c === ' ' || (c >= '\t' && c <= '\r'),
}));
const perl = new Map([['d', digit], ['w', word], ['s', c => blank(c) || c === '\n' || c === '\f' || c === '\r']]);

function group(test, fold, negative, ranges = 1) {
  const member = fold ? folded(test) : test;
  return { test: negative ? c => !member(c) : member, runes: 2 * ranges };
}

export function asciiClass(name, fold, named) {
  const negative = named ? name.startsWith('^') : name >= 'A' && name <= 'Z';
  const key = negative && named ? name.slice(1) : name;
  const test = named ? posix.get(key) : perl.get(key.toLowerCase());
  if (test) return group(test, fold, negative);
}

export function interval(lo, hi, fold) {
  const cls = group(c => c.codePointAt(0) >= lo && c.codePointAt(0) <= hi, fold, false);
  cls.width = hi - lo + 1;
  if (hi - lo <= 1) {
    const chars = new Set();
    for (let i = lo; i <= hi; i++) {
      const ch = String.fromCodePoint(i);
      for (const member of fold ? orbit(ch) : ch) chars.add(member);
    }
    cls.chars = chars;
  }
  return cls;
}

// What a negated class of ranges so wide that at most two characters may be left still matches, else null.
export function remainder(test, width) {
  if (width < 0x110000 - 2) return null;
  const chars = new Set();
  for (let i = 0; i <= 0x10ffff && chars.size < 3; i++) {
    if (test(String.fromCodePoint(i))) chars.add(String.fromCodePoint(i));
  }
  return chars;
}

// A singleton or a complete two-rune fold pair counts as a literal for Go's depth checks.
export function classLiteral(chars) {
  const [a, b] = chars;
  if (chars.size === 1) return { ch: a, fold: false };
  if (chars.size === 2 && (orbit(a) === a + b || orbit(a) === b + a)) return { ch: a, fold: true };
}

const properties = new Map();
const canon = name => name.replaceAll('_', '').replaceAll(' ', '').replaceAll('-', '').toLowerCase();
// Number of disjoint ranges after merging Go's FoldCategory/FoldScript additions.
// LC has no separate fold table in this release.
const foldedCounts = new Map(Object.entries({
  L: 685, Ll: 143, Lt: 9, Lu: 176, M: 330, Mn: 368, Common: 178, Greek: 38, Inherited: 33, ASCII: 3,
}));

function install(entries, prefix) {
  for (const item of entries) {
    const [name, count] = item.split(':');
    const property = new RegExp('\\p{' + prefix + name + '}', 'u');
    properties.set(canon(name), { test: c => property.test(c), foldedSize: foldedCounts.get(name), size: Number(count) });
  }
}

install(categories, '');
install(scripts, 'Script=');
install(['Any:1', 'Assigned:735', 'ASCII:1'], '');
for (const alias of aliases) {
  const [name, short] = alias.split(':');
  properties.set(canon(name), properties.get(canon(short)));
}

export function unicodeClass(name, fold, negative) {
  if (name.startsWith('^')) {
    name = name.slice(1);
    negative = !negative;
  }
  // Go's name canonicalization only changes ASCII letters.
  for (const c of name) if (c > '\x7f') return;
  const entry = properties.get(canon(name));
  if (entry) {
    const { test, foldedSize } = entry;
    const size = fold && foldedSize ? foldedSize : entry.size;
    const ranges = negative ? size + 1 - Number(test('\0')) - Number(test('\u{10ffff}')) : size;
    return group(test, fold && foldedSize !== undefined, negative, ranges);
  }
}
