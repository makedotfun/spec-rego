// L078-regex-globs: regex.globs_match: whether two regular expressions over a glob subset intersect. Its row is in
// DESIGN.md "Leaves".
//
// OPA's builtinGlobsMatch over github.com/yashtewari/glob-intersection v0.2.0 (NonEmpty): each glob is tokens of a
// character, `.` or a `[...]` set (ranges `a-z`, `\` escaping anything), each with a `+` or `*` flag or none;
// adjacent flagged equal tokens merge (`a+a*` is `a+`). The globs intersect when, after their matching unflagged
// prefixes and suffixes are trimmed, a walk pairing tokens and letting a flagged token swallow the other side's
// tokens reaches both ends. A malformed glob is `input:<glob>, pos:<rune index>, <reason>: the input provided is
// invalid`, this builtin's eval_builtin_error.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const GLOBS = 'regex.globs_match';
const CHAR = 0;
const DOT = 1;
const SET = 2;
const NONE = 0;
const PLUS = 1;
const STAR = 2;
const FLAGS = new Map([['+', PLUS], ['*', STAR]]);

class GlobSyntaxError extends Error {}

const cp = (ch) => ch.codePointAt(0);

class Tokenizer {
  constructor(input) {
    this.input = Array.from(input);
  }

  fail(index, message) {
    throw new GlobSyntaxError(`input:${this.input.join('')}, pos:${index}, ${message}: the input provided is invalid`);
  }

  // rune: the character at `index` with whether a `\` escaped it, as {next, r, escaped}; null at the end.
  rune(index) {
    const { input } = this;
    if (index >= input.length) return null;
    if (input[index] !== '\\') return { next: index + 1, r: input[index], escaped: false };
    if (index === input.length - 1) this.fail(index, 'input ends with a \\ (escape) character');
    return { next: index + 2, r: input[index + 1], escaped: true };
  }

  // set: the `[...]` set whose `[` is just before `index`.
  set(index) {
    const runes = new Set();
    let prev = null;
    let next = index;
    for (let cur = this.rune(next); cur !== null; cur = this.rune(next)) {
      next = cur.next;
      const { r, escaped } = cur;
      if (!escaped && r === '-') {
        if (prev === null) this.fail(next, "range character '-' must be preceded by a Unicode character");
        if (next >= this.input.length - 1) this.fail(next, "range character '-' must be followed by a Unicode character");
        const hi = this.rune(next);
        next = hi.next;
        if (!hi.escaped && (hi.r === ']' || hi.r === '-')) {
          this.fail(next, "range character '-' cannot be followed by a special symbol");
        }
        if (cp(hi.r) < cp(prev)) this.fail(next, `range is out of order: '${hi.r}' comes before '${prev}' in Unicode`);
        for (let x = cp(prev); x <= cp(hi.r); x += 1) runes.add(x);
        prev = null;
      } else if (!escaped && r === ']') {
        return { next, token: { type: SET, flag: NONE, runes } };
      } else {
        runes.add(cp(r));
        prev = r;
      }
    }
    return this.fail(next, 'found [ without matching ]');
  }

  // token: the token at `index` with its flag, as {next, token}; null at the end.
  token(index) {
    const first = this.rune(index);
    if (first === null) return null;
    let { next } = first;
    let token;
    const { r, escaped } = first;
    if (escaped) token = { type: CHAR, flag: NONE, r: cp(r) };
    else if (r === '.') token = { type: DOT, flag: NONE };
    else if (r === ']') this.fail(next, "set-close ']' with no preceding '['");
    else if (r === '[') ({ next, token } = this.set(next));
    else if (FLAGS.has(r)) this.fail(next, `flag '${r}' must be preceded by a non-flag`);
    else token = { type: CHAR, flag: NONE, r: cp(r) };
    const flag = this.rune(next);
    if (flag !== null && !flag.escaped && FLAGS.has(flag.r)) {
      token.flag = FLAGS.get(flag.r);
      next = flag.next;
    }
    return { next, token };
  }

  tokens() {
    const out = [];
    for (let t = this.token(0); t !== null; t = this.token(t.next)) out.push(t.token);
    return out;
  }
}

// equal: the same token, flags aside.
function equal(a, b) {
  if (a.type !== b.type) return false;
  if (a.type === CHAR) return a.r === b.r;
  if (a.type === DOT) return true;
  return a.runes.size === b.runes.size && [...a.runes].every((k) => b.runes.has(k));
}

// simplify: adjacent flagged equal tokens become one, `+` winning over `*`.
function simplify(tokens) {
  if (tokens.length === 0) return tokens;
  const simple = [tokens[0]];
  for (const t of tokens.slice(1)) {
    const latest = simple[simple.length - 1];
    if (t.flag !== NONE && latest.flag !== NONE && equal(t, latest)) {
      latest.flag = t.flag === PLUS || latest.flag === PLUS ? PLUS : STAR;
    } else {
      simple.push(t);
    }
  }
  return simple;
}

// match: whether two tokens can stand for the same character, flags aside.
function match(a, b) {
  if (a.type === DOT || b.type === DOT) return true;
  if (a.type === CHAR && b.type === CHAR) return a.r === b.r;
  if (a.type === SET && b.type === SET) return [...a.runes].some((k) => b.runes.has(k));
  return a.type === CHAR ? b.runes.has(a.r) : a.runes.has(b.r);
}

const glob = (input) => simplify(new Tokenizer(input).tokens());

// trimGlobs: the globs without their matching unflagged prefix and suffix (one token of each kept), or null when
// the prefixes or suffixes differ.
function trimGlobs(g1, g2) {
  let l = 0;
  for (; l < g1.length && l < g2.length && g1[l].flag === NONE && g2[l].flag === NONE; l += 1) {
    if (!match(g1[l], g2[l])) return null;
  }
  if (l > 0) l -= 1;
  let r1 = g1.length - 1;
  let r2 = g2.length - 1;
  for (; r1 >= 0 && r1 >= l && r2 >= 0 && r2 >= l && g1[r1].flag === NONE && g2[r2].flag === NONE; r1 -= 1, r2 -= 1) {
    if (!match(g1[r1], g2[r2])) return null;
  }
  if (r1 < g1.length - 1) {
    r1 += 1;
    r2 += 1;
  }
  return [g1.slice(l, r1 + 1), g2.slice(l, r2 + 1)];
}

function intersectNormal(g1, g2) {
  let i = 0;
  let j = 0;
  for (; i < g1.length && j < g2.length; i += 1, j += 1) {
    if (g1[i].flag !== NONE || g2[j].flag !== NONE) return intersectSpecial(g1.slice(i), g2.slice(j));
    if (!match(g1[i], g2[j])) return false;
  }
  return i === g1.length && j === g2.length;
}

function intersectSpecial(g1, g2) {
  const [flagged, other] = g1[0].flag !== NONE ? [g1, g2] : [g2, g1];
  if (flagged[0].flag === PLUS) return intersectPlus(flagged, other);
  return intersectStar(flagged, other);
}

function intersectPlus(plussed, other) {
  if (!match(plussed[0], other[0])) return false;
  if (intersectStar(plussed, other.slice(1))) return true;
  return other[0].flag !== NONE && intersectNormal(plussed.slice(1), other);
}

function intersectStar(starred, other) {
  const starToken = starred[0];
  const nextToken = starred.length > 1 ? starred[1] : null;
  for (let i = 0; i < other.length; i += 1) {
    const t = other[i];
    if (nextToken !== null && match(t, nextToken) && intersectNormal(starred.slice(1), other.slice(i))) return true;
    if (!match(t, starToken)) return false;
  }
  return nextToken === null;
}

// nonEmpty: whether the globs' intersection matches some non-empty string.
function nonEmpty(lhs, rhs) {
  const g1 = glob(lhs);
  const g2 = glob(rhs);
  const trimmed = trimGlobs(g1, g2);
  return trimmed !== null && intersectNormal(trimmed[0], trimmed[1]);
}

defineBuiltin(GLOBS, {
  fn: ([glob1, glob2]) => {
    const s1 = operandOf(GLOBS, 1, glob1, 'string');
    const s2 = operandOf(GLOBS, 2, glob2, 'string');
    try {
      return nonEmpty(s1, s2);
    } catch (e) {
      if (e instanceof GlobSyntaxError) throw builtinError(GLOBS, e.message);
      throw e;
    }
  },
});
