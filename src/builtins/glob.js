// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Its row is in DESIGN.md
// "Leaves".
//
// glob.match(pattern, delimiters, string) is OPA's builtin over gobwas/glob's Compile: `*` matches any run of
// non-delimiter characters, `**` any run at all (it is not a globstar: `**/x` still needs the `/`), `?` one
// non-delimiter character, `[...]` one character of a class, `{a,b}` one of its alternatives (which may nest
// and may be empty), and `\c` the literal c. A class is either a single range `[lo-hi]` (negated `[!lo-hi]`)
// or a list of characters (`[abc]`, `[!abc]`) in which `-` is a literal, so `[a-z0-9]` is the list
// a, -, z, 0, 9 and not two ranges; the delimiters limit only `*` and `?`, never a class or a literal.
// Delimiters: null is none, an empty array is the default ["."], and every element of a non-empty array must
// be a single character. Matching is over code points, as gobwas matches over runes. A malformed pattern is a
// builtin error in gobwas's words, `glob: syntax error at <byte offset>: <reason>`.
//
// glob.quote_meta is OPA's, not gobwas's QuoteMeta: it escapes asterisks only, every `*` becoming `\*`, and
// leaves `?`, brackets, braces and backslashes as they are.

import { builtinError, operandElementError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'glob.match';

// A malformed pattern: gobwas's SyntaxError, `glob: syntax error at <byte offset>: <reason>`, as a builtin
// error of glob.match. `at` counts code points into `chars`; the offset written counts UTF-8 bytes.
function syntaxError(chars, at, reason) {
  let offset = 0;
  for (const ch of chars.slice(0, at)) {
    const cp = ch.codePointAt(0);
    offset += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  throw builtinError(NAME, `glob: syntax error at ${offset}: ${reason}`);
}

// The alternatives of a `{...}` at the parser's head: patterns split by commas that are not nested or escaped,
// an empty alternative matching the empty string.
function parseAlternatives(p) {
  p.i += 1;
  const options = [];
  for (;;) {
    options.push(parseSequence(p, true));
    if (p.i >= p.chars.length) syntaxError(p.chars, p.chars.length, 'unclosed `{`');
    if (p.chars[p.i] === '}') {
      p.i += 1;
      return { kind: 'alternatives', options };
    }
    p.i += 1; // the comma between two alternatives
  }
}

// A character class at the parser's head, as {kind, not, lo, hi} for a range or {kind, not, set} for a list.
// The class is a range exactly when its content is three characters with an unescaped `-` in the middle;
// otherwise every character of the content (escapes resolved) is a member, `-` among them.
function parseClass(p) {
  const start = p.i;
  p.i += 1;
  const not = p.chars[p.i] === '!';
  if (not) p.i += 1;
  const units = [];
  for (;;) {
    if (p.i >= p.chars.length) syntaxError(p.chars, p.chars.length, 'unclosed `[`');
    const ch = p.chars[p.i];
    if (ch === ']') {
      p.i += 1;
      break;
    }
    if (ch === '\\') {
      if (p.i + 1 >= p.chars.length) syntaxError(p.chars, p.chars.length, 'unclosed `\\`');
      units.push({ ch: p.chars[p.i + 1], escaped: true });
      p.i += 2;
    } else {
      units.push({ ch, escaped: false });
      p.i += 1;
    }
  }
  if (units.length === 0) syntaxError(p.chars, start, 'empty character class');
  if (units.length === 3 && units[1].ch === '-' && !units[1].escaped) {
    const lo = units[0].ch.codePointAt(0);
    const hi = units[2].ch.codePointAt(0);
    if (lo > hi) syntaxError(p.chars, start, `invalid range \`${units[0].ch}-${units[2].ch}\``);
    return { kind: 'class', not, lo, hi, set: null };
  }
  return { kind: 'class', not, lo: 0, hi: -1, set: new Set(units.map((u) => u.ch)) };
}

// One term at the parser's head.
function parseTerm(p) {
  const ch = p.chars[p.i];
  if (ch === '*') {
    const sup = p.chars[p.i + 1] === '*';
    p.i += sup ? 2 : 1;
    return { kind: 'star', sup };
  }
  if (ch === '?') {
    p.i += 1;
    return { kind: 'single' };
  }
  if (ch === '{') return parseAlternatives(p);
  if (ch === '[') return parseClass(p);
  if (ch === '\\') {
    if (p.i + 1 >= p.chars.length) syntaxError(p.chars, p.chars.length, 'unclosed `\\`');
    const literal = p.chars[p.i + 1];
    p.i += 2;
    return { kind: 'literal', ch: literal };
  }
  p.i += 1;
  return { kind: 'literal', ch };
}

// A run of terms: to the end of the pattern, or, inside `{...}`, to the comma or `}` that ends it. A `}` with
// no `{` open is a syntax error; a comma outside alternatives is a literal.
function parseSequence(p, inAlternatives) {
  const terms = [];
  while (p.i < p.chars.length) {
    const ch = p.chars[p.i];
    if (inAlternatives && (ch === ',' || ch === '}')) break;
    if (ch === '}') syntaxError(p.chars, p.i, 'unexpected `}`');
    terms.push(parseTerm(p));
  }
  return terms;
}

// The matcher of a class term: a character in (or, negated, out of) the range or the list. Delimiters do not
// limit a class.
function classTest(term) {
  if (term.set !== null) return (ch) => term.set.has(ch) !== term.not;
  return (ch) => {
    const cp = ch.codePointAt(0);
    return (cp >= term.lo && cp <= term.hi) !== term.not;
  };
}

// The compiled pattern as a nondeterministic automaton, simulated a code point at a time, so no pattern and
// string pair takes exponential time. A state is {eps: [state], steps: [{test, to}]}; a fragment is its
// [start, end] pair of states.
function compile(terms, delimiters) {
  const newState = () => ({ eps: [], steps: [] });
  const step = (test) => {
    const start = newState();
    const end = newState();
    start.steps.push({ test, to: end });
    return [start, end];
  };
  function buildTerm(term) {
    if (term.kind === 'literal') return step((ch) => ch === term.ch);
    if (term.kind === 'single') return step((ch) => !delimiters.has(ch));
    if (term.kind === 'class') return step(classTest(term));
    if (term.kind === 'star') {
      const start = newState();
      const end = newState();
      start.eps.push(end);
      start.steps.push({ test: (ch) => term.sup || !delimiters.has(ch), to: start });
      return [start, end];
    }
    const start = newState();
    const end = newState();
    for (const option of term.options) {
      const [from, to] = buildSequence(option);
      start.eps.push(from);
      to.eps.push(end);
    }
    return [start, end];
  }
  function buildSequence(seq) {
    const start = newState();
    let end = start;
    for (const term of seq) {
      const [from, to] = buildTerm(term);
      end.eps.push(from);
      end = to;
    }
    return [start, end];
  }
  const [start, end] = buildSequence(terms);
  return { start, end };
}

// The states reachable from `from` without consuming a character.
function closure(from) {
  const seen = new Set(from);
  const stack = [...from];
  while (stack.length > 0) {
    for (const next of stack.pop().eps) {
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return seen;
}

// Whether the compiled pattern matches the whole of `text`, code point by code point.
function matches(compiled, text) {
  let current = closure([compiled.start]);
  for (const ch of text) {
    const next = [];
    for (const state of current) {
      for (const { test, to } of state.steps) {
        if (test(ch)) next.push(to);
      }
    }
    if (next.length === 0) return false;
    current = closure(next);
  }
  return current.has(compiled.end);
}

// The delimiter set of operand 2: null is none, an empty array the default ".", and each element of a
// non-empty array one character.
function delimitersOf(value) {
  if (value === null) return new Set();
  if (!Array.isArray(value)) throw operandTypeError(NAME, 2, value, 'null', 'array');
  if (value.length === 0) return new Set(['.']);
  const delimiters = new Set();
  for (const element of value) {
    if (typeof element !== 'string') throw operandElementError(NAME, 2, value, element, 'string');
    const chars = [...element];
    if (chars.length !== 1) throw operandError(NAME, 2, 'must be array of single-character strings');
    delimiters.add(chars[0]);
  }
  return delimiters;
}

function globMatch([pattern, delimiters, text]) {
  operandOf(NAME, 1, pattern, 'string');
  const separator = delimitersOf(delimiters);
  operandOf(NAME, 3, text, 'string');
  const chars = [...pattern];
  const terms = parseSequence({ chars, i: 0 }, false);
  return matches(compile(terms, separator), text);
}

function globQuoteMeta([pattern]) {
  operandOf('glob.quote_meta', 1, pattern, 'string');
  return pattern.replaceAll('*', '\\*');
}

defineBuiltin('glob.match', { fn: globMatch });
defineBuiltin('glob.quote_meta', { fn: globQuoteMeta });
