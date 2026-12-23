// Character classes: the flat set Go's [...] needs (a union of predicates, optionally negated), POSIX
// classes, \p groups, and the [...] parser. Go has no && intersection: & is an ordinary literal (probed
// on OPA v1.23.0: [a&&b] matches a, b and &), and [ is a literal inside a class, so the first ] closes it.

import { parseEscape, regexpError } from './escapes.js';
import { foldOrbit, isDigit, isSpace, isWord } from './runes.js';

/** A class: `parts` predicates whose union is the set, `neg` complementing it. */
export function emptyCls() {
  return { parts: [], neg: false };
}

const rangePred = (lo, hi) => (cp) => cp >= lo && cp <= hi;
const anyOf = (parts) => (cp) => parts.some((p) => p(cp));

/** The membership test of `cls`, folding code points first when `fold` (the (?i) flag). */
export function classTest(cls, fold) {
  const base = anyOf(cls.parts);
  if (!fold) return cls.neg ? (cp) => !base(cp) : base;
  const folded = (cp) => foldOrbit(cp).some((c) => base(c));
  return cls.neg ? (cp) => !folded(cp) : folded;
}

/** The Perl class `name` (d, s, w), negated for the uppercase form. */
export function perlClass(name, neg) {
  const pred = name === 'd' ? isDigit : name === 's' ? isSpace : isWord;
  return { parts: [pred], neg };
}

const unicodeCache = new Map();

// Go's \p takes only general categories and scripts (plus Any and ASCII): Unicode properties such as
// White_Space or ASCII_Hex_Digit are not groups (probed on OPA v1.23.0). The 38 category names.
const CATEGORIES = new Set([
  'C', 'Cc', 'Cf', 'Cn', 'Co', 'Cs', 'L', 'Ll', 'Lm', 'Lo', 'Lt', 'Lu', 'M', 'Mc', 'Me', 'Mn',
  'N', 'Nd', 'Nl', 'No', 'P', 'Pc', 'Pd', 'Pe', 'Pf', 'Pi', 'Po', 'Ps', 'S', 'Sc', 'Sk', 'Sm',
  'So', 'Z', 'Zl', 'Zp', 'Zs',
]);

/** The \p group `name` (negated for \P), or Go's error with the escape's source text `src`. */
export function unicodeClass(name, neg, src) {
  if (name === 'Any') return { parts: [() => true], neg };
  if (name === 'ASCII') return { parts: [rangePred(0, 127)], neg };
  for (const ch of name) {
    const c = ch.charCodeAt(0);
    const ok = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || c === 95 || (c >= 97 && c <= 122);
    if (!ok) throw regexpError('invalid character class range', src);
  }
  let re = unicodeCache.get(name);
  if (re === undefined) {
    re = null;
    const patterns = CATEGORIES.has(name) ? [`\\p{${name}}`] : [`\\p{Script=${name}}`];
    for (const pattern of patterns) {
      try {
        re = RegExp(pattern, 'u');
        break;
      } catch {
        re = null;
      }
    }
    unicodeCache.set(name, re);
  }
  if (re === null) throw regexpError('invalid character class range', src);
  return { parts: [(cp) => re.test(String.fromCodePoint(cp))], neg };
}

// POSIX classes (Go's [:name:], ASCII only): name -> the predicates of the class.
const POSIX = new Map([
  ['alnum', [[48, 57], [65, 90], [97, 122]].map(([lo, hi]) => rangePred(lo, hi))],
  ['alpha', [rangePred(65, 90), rangePred(97, 122)]],
  ['ascii', [rangePred(0, 127)]],
  ['blank', [(cp) => cp === 9 || cp === 32]],
  ['cntrl', [rangePred(0, 31), rangePred(127, 127)]],
  ['digit', [rangePred(48, 57)]],
  ['graph', [rangePred(33, 126)]],
  ['lower', [rangePred(97, 122)]],
  ['print', [rangePred(32, 126)]],
  ['punct', [[33, 47], [58, 64], [91, 96], [123, 126]].map(([lo, hi]) => rangePred(lo, hi))],
  ['space', [(cp) => cp === 9 || cp === 10 || cp === 11 || cp === 12 || cp === 13 || cp === 32]],
  ['upper', [rangePred(65, 90)]],
  ['word', [isWord]],
  ['xdigit', [rangePred(48, 57), rangePred(65, 70), rangePred(97, 102)]],
]);

/** The POSIX class `[:name:]` / `[:^name:]` at `i`: {parts, neg, next}, or null when it is no POSIX class. */
function parsePosix(text, i) {
  if (text[i + 1] !== ':') return null;
  let j = i + 2;
  while (j < text.length && !(text[j] === ':' && text[j + 1] === ']')) j += 1;
  if (j >= text.length) return null;
  let name = text.slice(i + 2, j);
  let neg = false;
  if (name.startsWith('^')) {
    neg = true;
    name = name.slice(1);
  }
  const parts = POSIX.get(name);
  if (parts === undefined) throw regexpError('invalid character class range', text.slice(i, j + 2));
  return { parts, neg, next: j + 2 };
}

/** A class value's parts, unioned into `parts` (a negated value contributes one complement predicate). */
function addClass(parts, cls) {
  if (cls.neg) {
    const base = anyOf(cls.parts);
    parts.push((cp) => !base(cp));
  } else {
    parts.push(...cls.parts);
  }
}

/** The range end at `i` (after `-`): {cp, src, next}, or Go's error when it is no single rune. */
function rangeEnd(text, i, loSrc) {
  if (text[i] === '\\') {
    const esc = parseEscape(text, i, true);
    if (esc.kind !== 'lit') throw regexpError('invalid character class range', `${loSrc}-\\`);
    return { cp: esc.cp, src: text.slice(i, esc.next), next: esc.next };
  }
  if (text[i] === '[' && text[i + 1] === ':') throw regexpError('invalid character class range', `${loSrc}-[`);
  const cp = text.codePointAt(i);
  const w = cp > 0xffff ? 2 : 1;
  return { cp, src: text.slice(i, i + w), next: i + w };
}

/**
 * The class at `start` (the `[`) in `text`: {cls, next} with `next` past the closing ]. Errors are Go's.
 * The first ] is a literal; a range needs a single-rune end; [ is a literal, so the first ] closes the class.
 */
export function parseClass(text, start) {
  let i = start + 1;
  let neg = false;
  if (text[i] === '^') {
    neg = true;
    i += 1;
  }
  const parts = [];
  let first = true;
  while (true) {
    if (i >= text.length) throw regexpError('missing closing ]', text);
    if (text[i] === ']' && !first) return { cls: { parts, neg }, next: i + 1 };
    first = false;
    if (text[i] === '[') {
      const posix = parsePosix(text, i);
      if (posix !== null) {
        addClass(parts, posix);
        i = posix.next;
        continue;
      }
    }
    if (text[i] === '\\') {
      const esc = parseEscape(text, i, true);
      if (esc.kind === 'lit') {
        const loSrc = text.slice(i, esc.next);
        i = esc.next;
        if (text[i] === '-' && i + 1 < text.length && text[i + 1] !== ']') {
          const end = rangeEnd(text, i + 1, loSrc);
          if (esc.cp > end.cp) throw regexpError('invalid character class range', `${loSrc}-${end.src}`);
          parts.push(rangePred(esc.cp, end.cp));
          i = end.next;
        } else {
          parts.push(rangePred(esc.cp, esc.cp));
        }
        continue;
      }
      if (esc.kind === 'perl') addClass(parts, perlClass(esc.name, esc.neg));
      else addClass(parts, unicodeClass(esc.name, esc.neg, esc.src));
      i = esc.next;
      continue;
    }
    const cp = text.codePointAt(i);
    const w = cp > 0xffff ? 2 : 1;
    const loSrc = text.slice(i, i + w);
    i += w;
    if (text[i] === '-' && i + 1 < text.length && text[i + 1] !== ']') {
      const end = rangeEnd(text, i + 1, loSrc);
      if (cp > end.cp) throw regexpError('invalid character class range', `${loSrc}-${end.src}`);
      parts.push(rangePred(cp, end.cp));
      i = end.next;
    } else {
      parts.push(rangePred(cp, cp));
    }
  }
}
