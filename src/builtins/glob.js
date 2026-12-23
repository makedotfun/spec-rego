// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Its row is in DESIGN.md "Leaves".
//
// gobwas/glob, as OPA v1.23.0 compiles it: `*` is any run of non-delimiter characters, `**` any run at all (so
// `**/x` does not match `x`: the slash is a literal), `?` one non-delimiter character, `[...]` one character of a
// list or of a single lo-hi range (`!` right after the `[` negates; `^` is an ordinary list character, and a list
// and a range do not mix: `[a-cx]` is an error, `[ab-c]` a list holding `-`), `{a,b}` alternatives, which nest and
// may be empty, and `\c` the literal c. Delimiters bind only `*` and `?`: a class matches a delimiter it lists (or,
// negated, one it does not). The lexer/parser quirks stand: an unclosed `{` simply ends at the pattern's end, a
// trailing `\` is dropped, `}` and `,` outside braces and `]` outside a class are literals, and a NUL rune reads
// as the end of the pattern. Class errors carry gobwas's words. Delimiters: null is none, [] is ["."], and each
// element must be a single rune (OPA's RuneSliceOperand: "array of runes").
//
// Matching is an NFA simulation over the input's code points, so no pattern backtracks exponentially.

import { builtinError, operandElementError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, typeName } from '../core/value.js';

const NAME = 'glob.match';
const BREAKERS = new Set(['?', '*', '[', '{']);
const TERM_BREAKERS = new Set(['?', '*', '[', '{', ',', '}']);

// The parser's state: the pattern's code points and where it has read to. A NUL is the lexer's end of input.
const atEnd = (p) => p.pos >= p.runes.length || p.runes[p.pos] === '\0';
const peek = (p) => (atEnd(p) ? null : p.runes[p.pos]);

function parseText(p, inTerms) {
  const breakers = inTerms ? TERM_BREAKERS : BREAKERS;
  let text = '';
  while (!atEnd(p)) {
    const c = p.runes[p.pos];
    if (c === '\\') {
      p.pos += 1;
      if (atEnd(p)) break; // a trailing escape is dropped
      text += p.runes[p.pos];
      p.pos += 1;
    } else if (breakers.has(c)) {
      break;
    } else {
      text += c;
      p.pos += 1;
    }
  }
  return { kind: 'text', text };
}

// The `[...]` at p (the `[` unread): a negated or plain list of characters, or one lo-hi range. Which it is is
// decided by the second character: a `-` there makes a range of the first and third, and then `]` must follow.
function parseClass(p) {
  p.pos += 1; // [
  let not = false;
  let seenNot = false;
  for (;;) {
    if (atEnd(p)) throw builtinError(NAME, 'unexpected end of input');
    const r = p.runes[p.pos];
    p.pos += 1;
    if (!seenNot && r === '!') {
      not = true;
      seenNot = true;
      continue;
    }
    if (peek(p) === '-') return parseRange(p, r, not);
    p.pos -= 1; // the list's text is fetched from r again, escapes resolved, up to the closing ]
    return parseList(p, not);
  }
}

function parseRange(p, lo, not) {
  p.pos += 1; // -
  if (atEnd(p)) throw builtinError(NAME, 'unexpected end of input');
  const hi = p.runes[p.pos];
  p.pos += 1;
  if (hi.codePointAt(0) < lo.codePointAt(0)) {
    throw builtinError(NAME, `hi character '${hi}' should be greater than lo '${lo}'`);
  }
  if (atEnd(p)) throw builtinError(NAME, 'unexpected end of input');
  if (p.runes[p.pos] !== ']') throw builtinError(NAME, 'expected close range character');
  p.pos += 1;
  return { kind: 'range', lo: lo.codePointAt(0), hi: hi.codePointAt(0), not };
}

function parseList(p, not) {
  const chars = new Set();
  while (!atEnd(p)) {
    const c = p.runes[p.pos];
    if (c === ']') break;
    p.pos += 1;
    if (c === '\\') {
      if (atEnd(p)) break;
      chars.add(p.runes[p.pos]);
      p.pos += 1;
    } else {
      chars.add(c);
    }
  }
  if (atEnd(p)) throw builtinError(NAME, 'unexpected end of input');
  p.pos += 1; // ]
  if (chars.size === 0) throw builtinError(NAME, 'could not parse range');
  return { kind: 'list', chars, not };
}

// One alternative's terms, up to a `,` or `}` inside braces, or the pattern's end (an unclosed `{` ends there too).
function parsePattern(p, inTerms) {
  const nodes = [];
  while (!atEnd(p)) {
    const c = p.runes[p.pos];
    if (inTerms && (c === ',' || c === '}')) break;
    if (c === '{') nodes.push(parseAlternatives(p));
    else if (c === '[') nodes.push(parseClass(p));
    else if (c === '?') {
      p.pos += 1;
      nodes.push({ kind: 'single' });
    } else if (c === '*') {
      const sup = p.runes[p.pos + 1] === '*';
      p.pos += sup ? 2 : 1;
      nodes.push({ kind: sup ? 'super' : 'any' });
    } else nodes.push(parseText(p, inTerms));
  }
  return nodes;
}

function parseAlternatives(p) {
  p.pos += 1; // {
  const options = [];
  for (;;) {
    options.push(parsePattern(p, true));
    if (peek(p) === ',') {
      p.pos += 1;
      continue;
    }
    if (peek(p) === '}') p.pos += 1;
    return { kind: 'alt', options };
  }
}

// The NFA: states of epsilon moves and character edges (a test on one code point). build() returns [start, end].
function newState(nfa) {
  nfa.push({ eps: [], edges: [] });
  return nfa.length - 1;
}

function buildEdge(nfa, test) {
  const start = newState(nfa);
  const end = newState(nfa);
  nfa[start].edges.push({ test, to: end });
  return [start, end];
}

function buildRun(nfa, test) {
  const start = newState(nfa);
  const end = newState(nfa);
  nfa[start].eps.push(end);
  nfa[start].edges.push({ test, to: start });
  return [start, end];
}

function buildNode(nfa, node, delimiters) {
  if (node.kind === 'text') return buildSeq(nfa, [...node.text].map((c) => ({ kind: 'char', c })), delimiters);
  if (node.kind === 'char') return buildEdge(nfa, (c) => c === node.c);
  if (node.kind === 'any') return buildRun(nfa, (c) => !delimiters.has(c));
  if (node.kind === 'super') return buildRun(nfa, () => true);
  if (node.kind === 'single') return buildEdge(nfa, (c) => !delimiters.has(c));
  if (node.kind === 'list') return buildEdge(nfa, (c) => node.chars.has(c) !== node.not);
  if (node.kind === 'range') {
    return buildEdge(nfa, (c) => (c.codePointAt(0) >= node.lo && c.codePointAt(0) <= node.hi) !== node.not);
  }
  const start = newState(nfa);
  const end = newState(nfa);
  for (const option of node.options) {
    const [s, e] = buildSeq(nfa, option, delimiters);
    nfa[start].eps.push(s);
    nfa[e].eps.push(end);
  }
  return [start, end];
}

function buildSeq(nfa, nodes, delimiters) {
  const start = newState(nfa);
  let tail = start;
  for (const node of nodes) {
    const [s, e] = buildNode(nfa, node, delimiters);
    nfa[tail].eps.push(s);
    tail = e;
  }
  const end = newState(nfa);
  nfa[tail].eps.push(end);
  return [start, end];
}

function closure(nfa, states) {
  const seen = new Set(states);
  const stack = [...states];
  while (stack.length > 0) {
    for (const next of nfa[stack.pop()].eps) {
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return seen;
}

function matches(nodes, delimiters, input) {
  const nfa = [];
  const [start, end] = buildSeq(nfa, nodes, delimiters);
  let current = closure(nfa, [start]);
  for (const c of input) {
    const next = [];
    for (const state of current) {
      for (const edge of nfa[state].edges) if (edge.test(c)) next.push(edge.to);
    }
    if (next.length === 0) return false;
    current = closure(nfa, next);
  }
  return current.has(end);
}

// Operand 2: null (no delimiters), [] (the default "."), or an array of single-rune strings.
function delimitersOf(value) {
  if (value === null) return new Set();
  if (!isArray(value)) throw operandError(NAME, 2, `must be array of runes but got ${typeName(value)}`);
  const delimiters = new Set();
  for (const item of value) {
    if (typeof item !== 'string' || [...item].length !== 1) throw operandElementError(NAME, 2, value, item, 'rune');
    delimiters.add(item);
  }
  return delimiters.size === 0 ? new Set(['.']) : delimiters;
}

defineBuiltin(NAME, {
  fn: ([pattern, delimiters, match]) => {
    operandOf(NAME, 1, pattern, 'string');
    const delims = delimitersOf(delimiters);
    operandOf(NAME, 3, match, 'string');
    const nodes = parsePattern({ runes: [...pattern], pos: 0 }, false);
    return matches(nodes, delims, match);
  },
});

const META = new Set(['*', '?', '\\', '[', ']', '{', '}']);

defineBuiltin('glob.quote_meta', {
  fn: ([pattern]) => {
    operandOf('glob.quote_meta', 1, pattern, 'string');
    return [...pattern].map((c) => (META.has(c) ? `\\${c}` : c)).join('');
  },
});
