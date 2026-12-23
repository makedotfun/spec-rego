// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Its row is in
// DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/glob.go) over gobwas/glob: the pattern is checked, then the delimiters,
// then the string to match, and only then compiled, so a bad pattern is reported after every
// operand error. Delimiters of null mean none; an empty array means the default ["."]; otherwise
// each element must be a single character (a rune), and a longer, empty or non-string element is
// `operand 2 must be array of runes but got array containing <type>`, OPA's RuneSliceOperand words.
// A pattern gobwas/glob refuses is an eval_builtin_error with its message unchanged.
//
// The pattern language, gobwas/glob's lexer and parser as they are, quirks included:
// - `*` is any run of non-delimiter characters, `**` any run at all, `?` one non-delimiter
//   character; a run of asterisks is read in pairs, so `***` is `**` then `*`;
// - `[abc]` and `[!abc]` are one character in (or not in) the list, `[a-z]` and `[!a-z]` one in
//   (or not in) the range; a class is a list or a single range, never both, so `[a-cx]` is
//   `expected close range character`, `[a-]` and `[abc` are `unexpected end of input`, `[]` and
//   `[!]` are `could not parse range`, and `[z-a]` is `hi character 'a' should be greater than
//   lo 'z'` (equal ends are allowed). A `-` that is not between the two ends of a range is a list
//   character, as in `[-a]` and `[ab-c]`. Classes are not limited by the delimiters;
// - `{a,b}` is an alternative of patterns, nesting and empty alternatives included; an unclosed
//   `{` is not an error, the alternatives simply run to the end of the pattern. Outside braces
//   `,` and `}` are literal characters;
// - `\` escapes the next character, in text and in a class list; a trailing `\` is dropped, so
//   `abc\` matches `abc` and `\` alone matches the empty string. A literal U+FFFD, which Go's
//   rune decoding cannot tell from invalid UTF-8, is `could not read rune`.
// Matching is over Unicode code points, as Go's runes are, and is a plain NFA simulation, so no
// pattern makes it exponential. glob.quote_meta escapes gobwas/glob's meta characters
// `* ? \ [ ] { }` with a backslash and leaves everything else, commas included, alone.

import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';
import { parsePattern } from './glob/parse.js';

// The pattern as an NFA of epsilon moves and one-character tests, simulated over the input.
function compileMatcher(root, delimiters) {
  const states = [];
  const newState = () => states.push({ eps: [], moves: [] }) - 1;
  const fragment = (test) => {
    const start = newState();
    const end = newState();
    if (test === null) states[start].eps.push(end);
    else states[start].moves.push({ test, to: end });
    return { start, end };
  };
  const star = (test) => {
    const start = newState();
    const end = newState();
    const inner = fragment(test);
    states[start].eps.push(inner.start, end);
    states[inner.end].eps.push(inner.start, end);
    return { start, end };
  };
  const build = (n) => {
    if (n.kind === 'pattern' || n.kind === 'anyOf') {
      const parts = n.children.map(build);
      if (n.kind === 'anyOf') {
        const start = newState();
        const end = newState();
        for (const part of parts) {
          states[start].eps.push(part.start);
          states[part.end].eps.push(end);
        }
        return { start, end };
      }
      if (parts.length === 0) return fragment(null);
      for (let i = 0; i + 1 < parts.length; i += 1) states[parts[i].end].eps.push(parts[i + 1].start);
      return { start: parts[0].start, end: parts[parts.length - 1].end };
    }
    if (n.kind === 'text') {
      const parts = [...n.value].map((ch) => fragment((c) => c === ch));
      for (let i = 0; i + 1 < parts.length; i += 1) states[parts[i].end].eps.push(parts[i + 1].start);
      return { start: parts[0].start, end: parts[parts.length - 1].end };
    }
    if (n.kind === 'any') return star((c) => !delimiters.has(c));
    if (n.kind === 'super') return star(() => true);
    if (n.kind === 'single') return fragment((c) => !delimiters.has(c));
    if (n.kind === 'list') {
      const set = new Set([...n.value.chars]);
      return fragment((c) => set.has(c) !== n.value.not);
    }
    const lo = n.value.lo.codePointAt(0);
    const hi = n.value.hi.codePointAt(0);
    return fragment((c) => {
      const cp = c.codePointAt(0);
      return (cp >= lo && cp <= hi) !== n.value.not;
    });
  };
  const whole = build(root);
  const closure = (set) => {
    const stack = [...set];
    while (stack.length > 0) {
      for (const next of states[stack.pop()].eps) {
        if (!set.has(next)) {
          set.add(next);
          stack.push(next);
        }
      }
    }
    return set;
  };
  return (input) => {
    let current = closure(new Set([whole.start]));
    for (const ch of input) {
      const next = new Set();
      for (const state of current) {
        for (const move of states[state].moves) {
          if (move.test(ch)) next.add(move.to);
        }
      }
      if (next.size === 0) return false;
      current = closure(next);
    }
    return current.has(whole.end);
  };
}

function delimitersOf(name, value) {
  if (value === null) return new Set();
  operandOf(name, 2, value, 'array');
  const delimiters = new Set();
  for (const element of value) {
    if (typeName(element) !== 'string' || [...element].length !== 1) {
      throw operandElementError(name, 2, value, element, 'rune');
    }
    delimiters.add(element);
  }
  if (delimiters.size === 0) delimiters.add('.');
  return delimiters;
}

defineBuiltin('glob.match', {
  fn: ([pattern, delimiters, match]) => {
    const name = 'glob.match';
    operandOf(name, 1, pattern, 'string');
    const delims = delimitersOf(name, delimiters);
    operandOf(name, 3, match, 'string');
    let root;
    try {
      root = parsePattern(pattern);
    } catch (err) {
      throw builtinError(name, err.message);
    }
    return compileMatcher(root, delims)(match);
  },
});

defineBuiltin('glob.quote_meta', {
  fn: ([pattern]) => operandOf('glob.quote_meta', 1, pattern, 'string')
    .replace(/[*?\\[\]{}]/g, (ch) => `\\${ch}`),
});
