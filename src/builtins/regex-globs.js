// L078-regex-globs: regex.globs_match: whether two regular expressions over a glob subset intersect. Its row is in
// DESIGN.md "Leaves".
//
// regex.globs_match(glob1, glob2) is OPA's builtin over yashtewari/glob-intersection's NonEmpty (v0.2.0, the version
// OPA v1.23.0 pins; Apache-2.0): true when the intersection of the two patterns matches a non-empty set of non-empty
// strings, with the library's own algorithm and quirks kept letter for letter. Only `.`, `*`, `+`, `[`, `-`, `]` and
// `\` are special: `.` is any character (a newline included), `*` and `+` repeat the token before them zero-or-more
// and one-or-more times, `[...]` is a set of characters and `lo-hi` ranges inside it (`^` and `!` are plain members,
// there is no negation, and `[]` is the empty set), and `\c` is the literal c, inside a set as well as outside.
// Every other character, `?`, `(`, `|`, `^`, `$`, `{` among them, is a literal. The whole pattern is anchored at
// both ends.
//
// The quirks are the library's, and OPA's answers carry them: two empty patterns match (true), an empty set matches
// a `.` (so `[]` against `.` is true, while `[]` against `[]` and against `a` is false), and a `-` in a set must
// have a character before it and a non-special one after it, so `[-a]`, `[a-]` and `[a-z-0]` are all errors rather
// than a literal hyphen. A malformed pattern is a builtin error in the library's words,
// `input:<pattern>, pos:<rune index>, <reason>: the input provided is invalid`.
//
// The intersection walk is the library's (trim the unflagged prefix and suffix, then gobble flagged tokens), with
// memoisation on the token indices so a pattern with many flags stays polynomial where the library is exponential;
// the answers are unchanged.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'regex.globs_match';

// A malformed pattern: the library's error, `input:<pattern>, pos:<index>, <reason>: the input provided is
// invalid`, as a builtin error. `pos` counts code points, and is the index just past the rune at fault except for a
// trailing backslash, where it is the backslash's own index.
function invalid(input, pos, reason) {
  throw builtinError(NAME, `input:${input}, pos:${pos}, ${reason}: the input provided is invalid`);
}

// The rune at `index` of `chars` (an array of code points), resolving a backslash escape: {next, ch, cp, escaped},
// or null at the end of the input. A backslash with nothing after it is an error at its own index.
function nextRune(input, chars, index) {
  if (index >= chars.length) return null;
  if (chars[index] === '\\') {
    if (index === chars.length - 1) invalid(input, index, 'input ends with a \\ (escape) character');
    const ch = chars[index + 1];
    return { next: index + 2, ch, cp: ch.codePointAt(0), escaped: true };
  }
  const ch = chars[index];
  return { next: index + 1, ch, cp: ch.codePointAt(0), escaped: false };
}

// A set's ranges with overlaps and adjacencies merged, in code point order, so two sets compare and overlap by
// their ranges alone however their members were written.
function mergedRanges(ranges) {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [lo, hi] of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else merged.push([lo, hi]);
  }
  return merged;
}

// The set token of a `[...]` whose `[` is just behind the parser: members and `lo-hi` ranges until the unescaped
// `]`. A `-` needs a member before it (a range just closed does not count) and a character after it that is not an
// unescaped `]` or `-`, and the range must not run backwards.
function parseSet(p) {
  const ranges = [];
  let prev = null;
  for (;;) {
    if (p.i >= p.chars.length) invalid(p.input, p.i, 'found [ without matching ]');
    const rune = nextRune(p.input, p.chars, p.i);
    p.i = rune.next;
    if (!rune.escaped && rune.ch === ']') break;
    if (!rune.escaped && rune.ch === '-') {
      if (prev === null) invalid(p.input, p.i, "range character '-' must be preceded by a Unicode character");
      if (p.i >= p.chars.length - 1) {
        invalid(p.input, p.i, "range character '-' must be followed by a Unicode character");
      }
      const hi = nextRune(p.input, p.chars, p.i);
      p.i = hi.next;
      if (!hi.escaped && (hi.ch === ']' || hi.ch === '-')) {
        invalid(p.input, p.i, "range character '-' cannot be followed by a special symbol");
      }
      if (hi.cp < prev.cp) {
        invalid(p.input, p.i, `range is out of order: '${hi.ch}' comes before '${prev.ch}' in Unicode`);
      }
      ranges.push([prev.cp, hi.cp]);
      prev = null;
    } else {
      ranges.push([rune.cp, rune.cp]);
      prev = rune;
    }
  }
  return { kind: 'set', cp: 0, ranges: mergedRanges(ranges), flag: '' };
}

// One token at the parser's head, with its `*` or `+` flag when one follows. A flag or a `]` with nothing before it
// is an error; an escaped character is always a literal.
function parseToken(p) {
  const rune = nextRune(p.input, p.chars, p.i);
  p.i = rune.next;
  let token;
  if (!rune.escaped && rune.ch === ']') {
    invalid(p.input, p.i, "set-close ']' with no preceding '['");
  } else if (!rune.escaped && (rune.ch === '+' || rune.ch === '*')) {
    invalid(p.input, p.i, `flag '${rune.ch}' must be preceded by a non-flag`);
  } else if (!rune.escaped && rune.ch === '[') {
    token = parseSet(p);
  } else if (!rune.escaped && rune.ch === '.') {
    token = { kind: 'dot', cp: 0, ranges: null, flag: '' };
  } else {
    token = { kind: 'char', cp: rune.cp, ranges: null, flag: '' };
  }
  if (p.i < p.chars.length) {
    const peek = nextRune(p.input, p.chars, p.i);
    if (!peek.escaped && (peek.ch === '+' || peek.ch === '*')) {
      token.flag = peek.ch;
      p.i = peek.next;
    }
  }
  return token;
}

// Two tokens with the same content, flags aside: the same character, two dots, or two sets with the same ranges.
function sameToken(a, b) {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'char') return a.cp === b.cp;
  if (a.kind === 'dot') return true;
  return a.ranges.length === b.ranges.length
    && a.ranges.every(([lo, hi], i) => lo === b.ranges[i][0] && hi === b.ranges[i][1]);
}

// The library's simplification: a run of equal flagged tokens collapses to one, `+` winning over `*`
// (`t+t*`, `t*t+` and `t+t+` are all `t+`; `t*t*` is `t*`).
function simplify(tokens) {
  const simple = [];
  for (const token of tokens) {
    const last = simple[simple.length - 1];
    if (last !== undefined && token.flag !== '' && last.flag !== '' && sameToken(token, last)) {
      if (token.flag === '+' || last.flag === '+') last.flag = '+';
    } else {
      simple.push(token);
    }
  }
  return simple;
}

// A pattern as its simplified tokens, or the library's error for a malformed one.
function parseGlob(input) {
  const p = { input, chars: [...input], i: 0 };
  const tokens = [];
  while (p.i < p.chars.length) tokens.push(parseToken(p));
  return simplify(tokens);
}

// Whether a code point is in a set token's ranges.
function inSet(cp, ranges) {
  return ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
}

// Whether two tokens can match one character, flags aside. A dot matches every token, the empty set included;
// two sets match when their ranges overlap.
function matchToken(a, b) {
  if (a.kind === 'dot' || b.kind === 'dot') return true;
  if (a.kind === 'char' && b.kind === 'char') return a.cp === b.cp;
  if (a.kind === 'char') return inSet(a.cp, b.ranges);
  if (b.kind === 'char') return inSet(b.cp, a.ranges);
  return a.ranges.some(([lo, hi]) => b.ranges.some(([lo2, hi2]) => lo <= hi2 && lo2 <= hi));
}

// The two globs with their matching unflagged prefix and suffix trimmed (one token of each left in place, so a
// glob that matched whole is not emptied), or null when a trimmed pair does not match.
function trimGlobs(g1, g2) {
  let l = 0;
  while (l < g1.length && l < g2.length && g1[l].flag === '' && g2[l].flag === '') {
    if (!matchToken(g1[l], g2[l])) return null;
    l += 1;
  }
  if (l > 0) l -= 1;
  let r1 = g1.length - 1;
  let r2 = g2.length - 1;
  while (r1 >= 0 && r1 >= l && r2 >= 0 && r2 >= l && g1[r1].flag === '' && g2[r2].flag === '') {
    if (!matchToken(g1[r1], g2[r2])) return null;
    r1 -= 1;
    r2 -= 1;
  }
  if (r1 < g1.length - 1) {
    r1 += 1;
    r2 += 1;
  }
  return [g1.slice(l, r1 + 1), g2.slice(l, r2 + 1)];
}

// Whether the trimmed globs intersect, by the library's walk over token indices (i into g1, j into g2), memoised
// per entry point: `normal` walks unflagged pairs, `plus` and `star` gobble from the other glob, `side` naming
// which glob holds the flagged token (1 or 2).
function intersect(g1, g2) {
  const memo = new Map();
  const once = (key, run) => {
    if (!memo.has(key)) memo.set(key, run());
    return memo.get(key);
  };

  function normal(i, j) {
    return once(`n${i},${j}`, () => {
      let a = i;
      let b = j;
      while (a < g1.length && b < g2.length) {
        if (g1[a].flag !== '' || g2[b].flag !== '') return special(a, b);
        if (!matchToken(g1[a], g2[b])) return false;
        a += 1;
        b += 1;
      }
      return a === g1.length && b === g2.length;
    });
  }

  function special(i, j) {
    if (g1[i].flag === '+') return plus(1, i, j);
    if (g1[i].flag === '*') return star(1, i, j);
    if (g2[j].flag === '+') return plus(2, i, j);
    return star(2, i, j);
  }

  // The `+` token at one side must match the other glob's head token; then it either keeps gobbling as a `*`
  // would, or, when that head token is itself flagged, is gobbled whole by it.
  function plus(side, i, j) {
    return once(`p${side},${i},${j}`, () => {
      const plussed = side === 1 ? g1[i] : g2[j];
      const other = side === 1 ? g2[j] : g1[i];
      if (!matchToken(plussed, other)) return false;
      if (side === 1 ? star(1, i, j + 1) : star(2, i + 1, j)) return true;
      return other.flag !== '' && (side === 1 ? normal(i + 1, j) : normal(i, j + 1));
    });
  }

  // The `*` (or, from `plus`, `+`) token gobbles the other glob's tokens while they match it; at each token that
  // matches the token after it, the rest of both globs is tried whole. Gobbling everything with nothing after the
  // flagged token is a match; with a token after it, it is not.
  function star(side, i, j) {
    return once(`s${side},${i},${j}`, () => {
      const starred = side === 1 ? g1 : g2;
      const other = side === 1 ? g2 : g1;
      const at = side === 1 ? i : j;
      const token = starred[at];
      const next = at + 1 < starred.length ? starred[at + 1] : null;
      for (let k = side === 1 ? j : i; k < other.length; k += 1) {
        const head = other[k];
        if (next !== null && matchToken(head, next)) {
          if (side === 1 ? normal(i + 1, k) : normal(k, j + 1)) return true;
          if (!matchToken(head, token)) return false;
        } else if (!matchToken(head, token)) {
          return false;
        }
      }
      return next === null;
    });
  }

  return normal(0, 0);
}

function globsMatch([glob1, glob2]) {
  operandOf(NAME, 1, glob1, 'string');
  operandOf(NAME, 2, glob2, 'string');
  const g1 = parseGlob(glob1);
  const g2 = parseGlob(glob2);
  const trimmed = trimGlobs(g1, g2);
  if (trimmed === null) return false;
  return intersect(trimmed[0], trimmed[1]);
}

defineBuiltin('regex.globs_match', { fn: globsMatch });
