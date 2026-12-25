// L078-regex-globs: regex.globs_match: whether two regular expressions over a glob subset intersect. Its row is in
// DESIGN.md "Leaves".
//
// OPA's builtinGlobsMatch is NonEmpty of the glob-intersection library (v0.2.0) OPA v1.23.0 vendors, not a regexp:
// - A glob is a list of tokens, each a character, `.` (any character) or a set `[...]`, with at most one flag, `*` or
//   `+`. A backslash makes the next character a literal anywhere; in a set `-` between two characters is a range,
//   `^` is a plain member and the first unescaped `]` ends it ("[]" is an empty set). Errors carry the whole glob and
//   a position: "input:<glob>, pos:<n>, <what>: the input provided is invalid", built with the glob inside the format
//   string of fmt.Errorf, so a % in it acts as a verb (re-done in regex-globs/gofmt.js).
// - Simplify merges a flagged token into the flagged token before it when they are equal (+ wins over *).
// - The intersection is the library's search, kept with its quirks: equal unflagged tokens are trimmed from both
//   ends (keeping one at each), then the globs walk in step; at the first flag the flagged glob (the left one when
//   both are) drives intersectPlus/intersectStar, and a walk that ends on one glob only fails. So "" and "" meet,
//   "a*" and "" do not, `.` meets any set, even "[]".

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { errorf } from './regex-globs/gofmt.js';

const CHAR = 0;
const DOT = 1;
const SET = 2;
const NONE = 0;
const PLUS = 1;
const STAR = 2;

class GlobFailure extends Error {}

function invalid(input, pos, what, ...args) {
  const format = `input:${input.join('')}, pos:${pos}, ${what}: %w`;
  const operands = [...args.map((value) => ({ type: 'string', value })), { type: 'error', value: 'the input provided is invalid' }];
  return new GlobFailure(errorf(format, operands));
}

// The rune at input[i]: [rune, escaped, index after], or null at the end.
function runeAt(input, i) {
  if (i >= input.length) return null;
  if (input[i] !== '\\') return [input[i], false, i + 1];
  if (i === input.length - 1) throw invalid(input, i, 'input ends with a \\ (escape) character');
  return [input[i + 1], true, i + 2];
}

// The ranges of a set sorted and merged, so that equal sets have equal ranges.
function normalize(ranges) {
  const out = [];
  for (const [lo, hi] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

// A set from just after its '[': [token, index after its ']'].
function setAt(input, from) {
  const ranges = [];
  let prev = null;
  let i = from;
  for (;;) {
    if (i >= input.length) throw invalid(input, input.length, 'found [ without matching ]');
    const [r, escaped, next] = runeAt(input, i);
    if (!escaped && r === ']') return [{ type: SET, ranges: normalize(ranges) }, next];
    if (escaped || r !== '-') {
      ranges.push([r.codePointAt(0), r.codePointAt(0)]);
      [prev, i] = [r, next];
      continue;
    }
    if (prev === null) throw invalid(input, i + 1, "range character '-' must be preceded by a Unicode character");
    if (next >= input.length - 1) throw invalid(input, i + 1, "range character '-' must be followed by a Unicode character");
    const [end, endEscaped, after] = runeAt(input, next);
    if (!endEscaped && (end === ']' || end === '-')) throw invalid(input, next + 1, "range character '-' cannot be followed by a special symbol");
    if (end.codePointAt(0) < prev.codePointAt(0)) throw invalid(input, after, "range is out of order: '%s' comes before '%s' in Unicode", end, prev);
    ranges.push([prev.codePointAt(0), end.codePointAt(0)]);
    [prev, i] = [null, after];
  }
}

function tokenAt(input, i) {
  const [r, escaped, next] = runeAt(input, i);
  if (escaped) return [{ type: CHAR, cp: r.codePointAt(0) }, next];
  if (r === '.') return [{ type: DOT }, next];
  if (r === '[') return setAt(input, next);
  if (r === ']') throw invalid(input, i + 1, "set-close ']' with no preceding '['");
  if (r === '*' || r === '+') throw invalid(input, i + 1, "flag '%s' must be preceded by a non-flag", r);
  return [{ type: CHAR, cp: r.codePointAt(0) }, next];
}

const sameSet = (a, b) => a.length === b.length && a.every(([lo, hi], k) => lo === b[k][0] && hi === b[k][1]);
const equal = (a, b) => a.type === b.type && (a.type === DOT || (a.type === CHAR ? a.cp === b.cp : sameSet(a.ranges, b.ranges)));

// NewGlob: the tokens with their flags, simplified.
function globOf(text) {
  const input = [...text];
  const tokens = [];
  for (let i = 0; i < input.length; ) {
    const [token, next] = tokenAt(input, i);
    const flag = runeAt(input, next);
    token.flag = flag !== null && !flag[1] && (flag[0] === '*' || flag[0] === '+') ? (flag[0] === '+' ? PLUS : STAR) : NONE;
    i = token.flag === NONE ? next : flag[2];
    const latest = tokens[tokens.length - 1];
    if (latest && token.flag !== NONE && latest.flag !== NONE && equal(token, latest)) {
      latest.flag = token.flag === PLUS || latest.flag === PLUS ? PLUS : STAR;
    } else tokens.push(token);
  }
  return tokens;
}

const inRanges = (ranges, cp) => ranges.some(([lo, hi]) => lo <= cp && cp <= hi);
const overlap = (a, b) => a.some(([lo, hi]) => b.some(([lo2, hi2]) => lo <= hi2 && lo2 <= hi));

// Whether two tokens can match one character (flags aside); a dot matches every set, even an empty one.
function match(a, b) {
  if (a.type > b.type) return match(b, a);
  if (a.type === DOT) return true;
  if (a.type === SET) return overlap(a.ranges, b.ranges);
  if (b.type === CHAR) return a.cp === b.cp;
  return b.type === DOT || inRanges(b.ranges, a.cp);
}

function intersectNormal(g1, g2) {
  let i = 0;
  for (; i < g1.length && i < g2.length; i++) {
    if (g1[i].flag !== NONE || g2[i].flag !== NONE) return intersectSpecial(g1.slice(i), g2.slice(i));
    if (!match(g1[i], g2[i])) return false;
  }
  return i === g1.length && i === g2.length;
}

function intersectSpecial(a, b) {
  const [flagged, other] = a[0].flag !== NONE ? [a, b] : [b, a];
  return flagged[0].flag === PLUS ? intersectPlus(flagged, other) : intersectStar(flagged, other);
}

function intersectPlus(p, o) {
  if (!match(p[0], o[0])) return false;
  if (intersectStar(p, o.slice(1))) return true;
  return o[0].flag !== NONE && intersectNormal(p.slice(1), o);
}

function intersectStar(s, o) {
  const [star, next] = s;
  for (let i = 0; i < o.length; i++) {
    if (next !== undefined && match(o[i], next) && intersectNormal(s.slice(1), o.slice(i))) return true;
    if (!match(o[i], star)) return false;
  }
  return next === undefined;
}

// trimGlobs and the walk: NonEmpty once both globs are made.
function nonEmpty(g1, g2) {
  let l = 0;
  for (; l < g1.length && l < g2.length && g1[l].flag === NONE && g2[l].flag === NONE; l++) if (!match(g1[l], g2[l])) return false;
  if (l > 0) l--;
  let r1 = g1.length - 1;
  let r2 = g2.length - 1;
  for (; r1 >= l && r2 >= l && g1[r1].flag === NONE && g2[r2].flag === NONE; r1--, r2--) if (!match(g1[r1], g2[r2])) return false;
  if (r1 < g1.length - 1) [r1, r2] = [r1 + 1, r2 + 1];
  return intersectNormal(g1.slice(l, r1 + 1), g2.slice(l, r2 + 1));
}

defineBuiltin('regex.globs_match', {
  fn: ([a, b]) => {
    const left = operandOf('regex.globs_match', 1, a, 'string');
    const right = operandOf('regex.globs_match', 2, b, 'string');
    try {
      return nonEmpty(globOf(left), globOf(right));
    } catch (e) {
      if (e instanceof GlobFailure) throw builtinError('regex.globs_match', e.message);
      throw e;
    }
  },
});
