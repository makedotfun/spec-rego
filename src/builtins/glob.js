// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Its row is in DESIGN.md
// "Leaves".
//
// OPA's glob.match(pattern, delimiters, match) compiles the pattern with gobwas/glob and matches the whole
// string against it, code point by code point (Go runes). The pattern language is:
//   *        any run (possibly empty) of non-delimiter characters
//   **       any run of characters, delimiters included (a run of 3+ stars is ** followed by *, and so on)
//   ?        one non-delimiter character
//   [abc]    one character of the list; [!abc] one character not in it. A '-' in a list is a literal, so
//            [a-zA-Z] is the list {a, -, z, A, Z}, not two ranges: gobwas classes are a list or one range.
//   [a-z]    one character in the range; [!a-z] one outside it. Only a class of exactly lo '-' hi (the '-'
//            unescaped) is a range, and a reversed range is a syntax error. Classes are not limited by the
//            delimiters: [.] matches a '.' delimiter, and [!a] matches one too.
//   {p,q}    any one of the comma-separated alternatives, each a pattern; alternatives may be empty and may
//            nest. A ',' outside braces is a literal, as are ']', '!' and '-' outside a class.
//   \c       the literal character c, whatever it is; a trailing '\' matches nothing (it is dropped), and an
//            unterminated '{' is closed by the end of the pattern, as gobwas accepts both.
// An unclosed '[' is "unexpected end of input", an empty class or a stray '}' an "unexpected token", all as
// eval_builtin_error under the builtin's name. Delimiters: null is no delimiter at all, [] is the default
// ['.'], and otherwise every element must be a single-character string. glob.quote_meta backslash-escapes
// exactly the meta characters * ? [ ] { } and '\' itself.
//
// Matching compiles the pattern to a small NFA (epsilon moves for '*'/'**' and alternatives, one transition
// per literal, '?' or class) and simulates the set of live states over the string's code points, so the cost
// is linear in the string for a fixed pattern: no backtracking, however the stars and alternatives nest.

import { builtinError, operandElementError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

const NAME = 'glob.match';
const META = new Set(['*', '?', '[', ']', '{', '}', '\\']);

function syntaxError(message) {
  return builtinError(NAME, message);
}

// A pattern parser over code points, with an explicit stack for '{' so deeply nested alternatives do not
// exhaust the call stack. Nodes: {kind:'text', chars}, {kind:'any'|'super'|'single'},
// {kind:'class', not, set|null, lo, hi}, {kind:'alt', alts} where each alt is a node list. A frame is one
// brace level (the root frame's alts is null): its finished alternatives, its current nodes and pending text.
function parsePattern(pattern) {
  const points = [...pattern];
  let at = 0;
  const root = { alts: null, nodes: [], text: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];

  function flush(frame) {
    if (frame.text.length > 0) frame.nodes.push({ kind: 'text', chars: frame.text });
    frame.text = [];
  }

  // Append a non-text node to the current frame, collapsing a run of stars into one: a '**' anywhere in
  // the run makes the whole run a '**', as it can already cross every delimiter the rest cannot.
  function append(node) {
    const frame = top();
    flush(frame);
    const last = frame.nodes[frame.nodes.length - 1];
    const star = (n) => n !== undefined && (n.kind === 'any' || n.kind === 'super');
    if (star(node) && star(last)) {
      if (node.kind === 'super') last.kind = 'super';
    } else {
      frame.nodes.push(node);
    }
  }

  function parseClass() {
    at += 1; // consume '['
    let not = false;
    if (points[at] === '!') {
      not = true;
      at += 1;
    }
    const items = [];
    for (;;) {
      if (at >= points.length) throw syntaxError('unexpected end of input');
      const ch = points[at];
      at += 1;
      if (ch === ']') break;
      if (ch === '\\') {
        if (at >= points.length) throw syntaxError('unexpected end of input');
        items.push({ ch: points[at], escaped: true });
        at += 1;
      } else {
        items.push({ ch, escaped: false });
      }
    }
    if (items.length === 0) throw syntaxError('unexpected token ]');
    const isRange = items.length === 3 && items[1].ch === '-' && !items[1].escaped;
    if (!isRange) return { kind: 'class', not, set: new Set(items.map((item) => item.ch)), lo: 0, hi: 0 };
    const lo = items[0].ch.codePointAt(0);
    const hi = items[2].ch.codePointAt(0);
    if (lo > hi) throw syntaxError('unexpected token -');
    return { kind: 'class', not, set: null, lo, hi };
  }

  // Close the innermost '{': its alternatives become one alt node in the frame around it.
  function closeBrace() {
    const frame = stack.pop();
    flush(frame);
    frame.alts.push(frame.nodes);
    append({ kind: 'alt', alts: frame.alts });
  }

  while (at < points.length) {
    const ch = points[at];
    if (ch === ',' && stack.length > 1) {
      const frame = top();
      flush(frame);
      frame.alts.push(frame.nodes);
      frame.nodes = [];
      at += 1;
    } else if (ch === '}') {
      if (stack.length === 1) throw syntaxError('unexpected token }');
      at += 1;
      closeBrace();
    } else if (ch === '{') {
      stack.push({ alts: [], nodes: [], text: [] });
      at += 1;
    } else if (ch === '*') {
      const superStar = points[at + 1] === '*';
      append({ kind: superStar ? 'super' : 'any' });
      at += superStar ? 2 : 1;
    } else if (ch === '?') {
      append({ kind: 'single' });
      at += 1;
    } else if (ch === '[') {
      append(parseClass());
    } else if (ch === '\\') {
      at += 1;
      if (at < points.length) {
        top().text.push(points[at]);
        at += 1;
      }
    } else {
      top().text.push(ch);
      at += 1;
    }
  }
  while (stack.length > 1) closeBrace(); // an unterminated '{' is closed by the end of the pattern
  flush(root);
  return root.nodes;
}

// The NFA: states are {eps: [state], moves: [{test, to}]}, a test being {kind:'lit', ch},
// {kind:'nonDelim'} ('?' and the '*' loop), {kind:'anyChar'} (the '**' loop) or a class node itself.
// Alternatives are compiled from an explicit job stack, again to keep nesting off the call stack.
function compile(nodes) {
  const newState = () => ({ eps: [], moves: [] });

  function compileNode(node, from, to, jobs) {
    if (node.kind === 'text') {
      let here = from;
      node.chars.forEach((ch, i) => {
        const next = i === node.chars.length - 1 ? to : newState();
        here.moves.push({ test: { kind: 'lit', ch }, to: next });
        here = next;
      });
    } else if (node.kind === 'any' || node.kind === 'super') {
      // The loop gets a state of its own: looping on `from` would let the star consume characters and
      // then leave by another alternative's epsilon move out of the shared `from` (as in {**/,}).
      const loop = newState();
      const test = { kind: node.kind === 'any' ? 'nonDelim' : 'anyChar' };
      from.eps.push(loop);
      loop.moves.push({ test, to: loop });
      loop.eps.push(to);
    } else if (node.kind === 'alt') {
      jobs.push({ alts: node.alts, from, to });
    } else {
      const test = node.kind === 'single' ? { kind: 'nonDelim' } : node;
      from.moves.push({ test, to });
    }
  }

  function compileSequence(seq, from, to, jobs) {
    let here = from;
    seq.forEach((node, i) => {
      const next = i === seq.length - 1 ? to : newState();
      compileNode(node, here, next, jobs);
      here = next;
    });
    if (seq.length === 0) from.eps.push(to);
  }

  const start = newState();
  const accept = newState();
  const jobs = [{ alts: [nodes], from: start, to: accept }];
  while (jobs.length > 0) {
    const job = jobs.pop();
    for (const alt of job.alts) compileSequence(alt, job.from, job.to, jobs);
  }
  return { start, accept };
}

function testPasses(test, ch, delimiters) {
  if (test.kind === 'lit') return ch === test.ch;
  if (test.kind === 'anyChar') return true;
  if (test.kind === 'nonDelim') return !delimiters.has(ch);
  const inside = test.set !== null
    ? test.set.has(ch)
    : ch.codePointAt(0) >= test.lo && ch.codePointAt(0) <= test.hi;
  return inside !== test.not;
}

function matches(nodes, delimiters, text) {
  const { start, accept } = compile(nodes);
  const closure = (seed) => {
    const live = new Set(seed);
    const stack = [...seed];
    while (stack.length > 0) {
      for (const next of stack.pop().eps) {
        if (!live.has(next)) {
          live.add(next);
          stack.push(next);
        }
      }
    }
    return live;
  };
  let live = closure([start]);
  for (const ch of text) {
    const seed = [];
    for (const state of live) {
      for (const move of state.moves) {
        if (testPasses(move.test, ch, delimiters)) seed.push(move.to);
      }
    }
    if (seed.length === 0) return false;
    live = closure(seed);
  }
  return live.has(accept);
}

// Operand 2: null is no delimiters, [] the default ['.'], else single-character strings.
function delimitersOf(value) {
  operandOf(NAME, 2, value, 'null', 'array');
  if (value === null) return new Set();
  if (value.length === 0) return new Set(['.']);
  const delimiters = new Set();
  for (const item of value) {
    if (typeName(item) !== 'string') throw operandElementError(NAME, 2, value, item, 'string');
    const points = [...item];
    if (points.length !== 1) throw operandError(NAME, 2, 'must be array of single-character strings');
    delimiters.add(points[0]);
  }
  return delimiters;
}

defineBuiltin(NAME, {
  fn: ([pattern, delimiters, text]) => {
    operandOf(NAME, 1, pattern, 'string');
    const delims = delimitersOf(delimiters);
    operandOf(NAME, 3, text, 'string');
    return matches(parsePattern(pattern), delims, text);
  },
});

defineBuiltin('glob.quote_meta', {
  fn: ([pattern]) => {
    operandOf('glob.quote_meta', 1, pattern, 'string');
    return [...pattern].map((ch) => (META.has(ch) ? `\\${ch}` : ch)).join('');
  },
});
