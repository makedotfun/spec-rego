// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta (OPA v1.23.0).
//
// `*` matches any sequence of non-delimiter characters, `**` any sequence,
// `?` one non-delimiter character, `[...]` a character list or a single
// lo-hi range (`!` after `[` negates; never both, so `[a-cx]` errors while
// `[ab-c]` is the list a, b, -, c), `{a,b}` alternatives (empty and nested
// allowed), `\c` the literal c; outside `{...}` a `,` or `}` is plain text.
// Delimiters limit only `*` and `?`. Delimiters null means none, [] the
// default ["."], each element one code point. Matching is over code points
// and the whole string must match (`**/x` does not match `x`). The lexer
// keeps gobwas's quirks: unclosed `{` accepted, trailing `\` dropped, a NUL
// reads as end of input where a term starts. Malformed classes are builtin
// errors in gobwas's words. The matcher is a Thompson NFA (no exponential
// backtracking). glob.quote_meta escapes * ? \ [ ] { } only.

import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const META = new Set(['*', '?', '\\', '[', ']', '{', '}']);
const TEXT_BREAKERS = new Set(['?', '*', '[', '{']);
const TERMS_BREAKERS = new Set(['?', '*', '[', '{', '}', ',']);
// --- lexer (gobwas/glob syntax/lexer, over code points) ---
function makeLexer(pattern) {
  return { src: [...pattern], pos: 0, queue: [], err: null, terms: 0, lastSize: 0 };
}
// The next code point, or null at end of input; a NUL also reads as end.
function read(lex) {
  if (lex.pos >= lex.src.length) { lex.lastSize = 0; return null; }
  const ch = lex.src[lex.pos];
  lex.pos += 1;
  lex.lastSize = 1;
  return ch === '\0' ? null : ch;
}
function unread(lex) {
  lex.pos -= lex.lastSize;
  lex.lastSize = 0;
}
function peek(lex) {
  if (lex.pos >= lex.src.length) return null;
  const ch = lex.src[lex.pos];
  return ch === '\0' ? null : ch;
}
function fetchText(lex, breakers) {
  const data = [];
  let escaped = false;
  for (;;) {
    const ch = read(lex);
    if (ch === null) break;
    if (!escaped && ch === '\\') {
      escaped = true;
      continue;
    }
    if (!escaped && breakers.has(ch)) {
      unread(lex);
      break;
    }
    escaped = false;
    data.push(ch);
  }
  if (data.length > 0) lex.queue.push({ type: 'text', raw: data.join('') });
}
function fetchRange(lex) {
  let wantHi = false; let wantClose = false; let seenNot = false;
  for (;;) {
    const ch = read(lex);
    if (ch === null) { lex.err = 'unexpected end of input'; return; }
    if (wantClose) {
      if (ch !== ']') lex.err = 'expected close range character';
      else lex.queue.push({ type: 'rangeClose', raw: ch });
      return;
    }
    if (wantHi) {
      lex.queue.push({ type: 'rangeHi', raw: ch });
      wantClose = true;
      continue;
    }
    if (!seenNot && ch === '!') {
      lex.queue.push({ type: 'not', raw: ch });
      seenNot = true;
      continue;
    }
    if (peek(lex) === '-') {
      lex.pos += 1;
      lex.queue.push({ type: 'rangeLo', raw: ch });
      lex.queue.push({ type: 'rangeBetween', raw: '-' });
      wantHi = true;
      continue;
    }
    unread(lex);
    fetchText(lex, new Set([']']));
    wantClose = true;
  }
}
function fetchItem(lex) {
  const ch = read(lex);
  if (ch === null) {
    lex.queue.push({ type: 'eof', raw: '' });
  } else if (ch === '{') {
    lex.terms += 1;
    lex.queue.push({ type: 'termsOpen', raw: ch });
  } else if (ch === ',' && lex.terms > 0) {
    lex.queue.push({ type: 'separator', raw: ch });
  } else if (ch === '}' && lex.terms > 0) {
    lex.queue.push({ type: 'termsClose', raw: ch });
    lex.terms -= 1;
  } else if (ch === '[') {
    lex.queue.push({ type: 'rangeOpen', raw: ch });
    fetchRange(lex);
  } else if (ch === '?') {
    lex.queue.push({ type: 'single', raw: ch });
  } else if (ch === '*') {
    if (read(lex) === '*') lex.queue.push({ type: 'super', raw: '**' });
    else {
      unread(lex);
      lex.queue.push({ type: 'any', raw: ch });
    }
  } else {
    unread(lex);
    fetchText(lex, lex.terms > 0 ? TERMS_BREAKERS : TEXT_BREAKERS);
  }
}
// A lexer error is reported ahead of any queued tokens, as in gobwas.
function nextToken(lex) {
  while (lex.err === null && lex.queue.length === 0) fetchItem(lex);
  if (lex.err !== null) return { type: 'error', raw: lex.err };
  return lex.queue.shift();
}
// --- parser: a sequence of nodes; alternatives nest ---
function parseRange(lex) {
  let not = false; let lo = null; let hi = null; let chars = '';
  for (;;) {
    const token = nextToken(lex);
    if (token.type === 'eof') throw builtinError('glob.match', 'unexpected end');
    if (token.type === 'error') throw builtinError('glob.match', token.raw);
    if (token.type === 'not') not = true;
    else if (token.type === 'rangeLo') lo = token.raw;
    else if (token.type === 'rangeHi') hi = checkHi(lo, token.raw);
    else if (token.type === 'text') chars = token.raw;
    else if (token.type === 'rangeClose') return rangeNode(not, lo, hi, chars);
  }
}
function checkHi(lo, hi) {
  if (hi.codePointAt(0) < lo.codePointAt(0)) {
    throw builtinError('glob.match', `hi character '${hi}' should be greater than lo '${lo}'`);
  }
  return hi;
}
function rangeNode(not, lo, hi, chars) {
  const isRange = lo !== null && hi !== null;
  const isChars = chars !== '';
  if (isChars === isRange) throw builtinError('glob.match', 'could not parse range');
  if (isRange) return { kind: 'range', not, lo: lo.codePointAt(0), hi: hi.codePointAt(0) };
  return { kind: 'list', not, chars: new Set([...chars]) };
}
function parsePattern(pattern) {
  const lex = makeLexer(pattern);
  const root = { kind: 'seq', items: [] };
  const stack = [root];
  for (;;) {
    const token = nextToken(lex);
    const top = stack[stack.length - 1];
    if (token.type === 'eof') return root;
    if (token.type === 'error') throw builtinError('glob.match', token.raw);
    if (token.type === 'termsOpen') openTerms(stack, top);
    else if (token.type === 'separator') nextAlternative(stack);
    else if (token.type === 'termsClose') stack.pop();
    else if (token.type === 'rangeOpen') top.items.push(parseRange(lex));
    else top.items.push(simpleNode(token));
  }
}
function openTerms(stack, top) {
  const anyOf = { kind: 'anyOf', alternatives: [{ kind: 'seq', items: [] }] };
  anyOf.alternatives[0].owner = anyOf;
  top.items.push(anyOf);
  stack.push(anyOf.alternatives[0]);
}
function nextAlternative(stack) {
  const finished = stack.pop();
  const anyOf = finished.owner;
  const alt = { kind: 'seq', items: [], owner: anyOf };
  anyOf.alternatives.push(alt);
  stack.push(alt);
}
function simpleNode(token) {
  if (token.type === 'text') return { kind: 'text', chars: [...token.raw] };
  return { kind: token.type }; // any, super, single
}
// --- NFA matcher ---
function predicate(node, delimiters) {
  if (node.kind === 'super') return () => true;
  if (node.kind === 'any' || node.kind === 'single') return (ch) => !delimiters.has(ch);
  if (node.kind === 'list') return (ch) => node.chars.has(ch) !== node.not;
  return (ch) => {
    const cp = ch.codePointAt(0);
    return (cp >= node.lo && cp <= node.hi) !== node.not;
  };
}
function build(node, states, delimiters) {
  const start = states.length;
  states.push({ eps: [], trans: [] });
  const end = states.length;
  states.push({ eps: [], trans: [] });
  fill(node, states, delimiters, start, end);
  return { start, end };
}
function fill(node, states, delimiters, start, end) {
  if (node.kind === 'seq') fillSeq(node, states, delimiters, start, end);
  else if (node.kind === 'anyOf') fillAnyOf(node, states, delimiters, start, end);
  else if (node.kind === 'text') fillText(node, states, start, end);
  else if (node.kind === 'any' || node.kind === 'super') {
    states[start].eps.push(end);
    states[start].trans.push({ test: predicate(node, delimiters), to: start });
  } else {
    states[start].trans.push({ test: predicate(node, delimiters), to: end });
  }
}
function fillSeq(node, states, delimiters, start, end) {
  let at = start;
  for (const item of node.items) {
    const frag = build(item, states, delimiters);
    states[at].eps.push(frag.start);
    at = frag.end;
  }
  states[at].eps.push(end);
}
function fillAnyOf(node, states, delimiters, start, end) {
  for (const alt of node.alternatives) {
    const frag = build(alt, states, delimiters);
    states[start].eps.push(frag.start);
    states[frag.end].eps.push(end);
  }
}
function fillText(node, states, start, end) {
  let at = start;
  for (const ch of node.chars) {
    const next = states.length;
    states.push({ eps: [], trans: [] });
    states[at].trans.push({ test: (c) => c === ch, to: next });
    at = next;
  }
  states[at].eps.push(end);
}
function closure(states, seeds) {
  const seen = new Set(seeds);
  const work = [...seeds];
  while (work.length > 0) {
    for (const to of states[work.pop()].eps) {
      if (!seen.has(to)) {
        seen.add(to);
        work.push(to);
      }
    }
  }
  return seen;
}
function matches(root, delimiters, input) {
  const states = [];
  const frag = build(root, states, delimiters);
  let current = closure(states, [frag.start]);
  for (const ch of input) {
    const seeds = [];
    for (const at of current) {
      for (const edge of states[at].trans) {
        if (edge.test(ch)) seeds.push(edge.to);
      }
    }
    if (seeds.length === 0) return false;
    current = closure(states, seeds);
  }
  return current.has(frag.end);
}
// --- operands and registration ---
function delimitersOf(value) {
  if (value === null) return new Set();
  operandOf('glob.match', 2, value, 'array');
  if (value.length === 0) return new Set(['.']);
  const delimiters = new Set();
  for (const element of value) {
    if (typeof element !== 'string' || [...element].length !== 1) {
      throw operandElementError('glob.match', 2, value, element, 'rune');
    }
    delimiters.add(element);
  }
  return delimiters;
}
defineBuiltin('glob.match', {
  fn: ([pattern, delimiters, match]) => {
    operandOf('glob.match', 1, pattern, 'string');
    const delims = delimitersOf(delimiters);
    operandOf('glob.match', 3, match, 'string');
    return matches(parsePattern(pattern), delims, match);
  },
});
defineBuiltin('glob.quote_meta', {
  fn: ([pattern]) => {
    operandOf('glob.quote_meta', 1, pattern, 'string');
    return [...pattern].map((ch) => (META.has(ch) ? `\\${ch}` : ch)).join('');
  },
});
