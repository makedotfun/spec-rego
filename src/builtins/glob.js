// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Its row is in DESIGN.md "Leaves".
//
// Patterns are read by ports of gobwas/glob v1.1.0's lexer and parser (`\` escapes, `?`, `*`, `**`, `[a-z]` and
// `[abc]` with `!` negation, nested `{a,b}`), errors `glob: syntax error at <byte offset>: <reason>`. `?` and `*`
// never match a delimiter (operand 2: null none, [] "."), `**` and a set or range may. The whole string must match,
// run as a Thompson automaton over code points, so no pattern backtracks.

import { builtinError, operandElementError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray } from '../core/value.js';

const EOF = -1;
const SPECIAL = new Set(['*', '?', '\\', '[', ']', '{', '}']);
const TEXT_BREAKERS = ['?', '*', '[', '{'];
const TERMS_BREAKERS = [...TEXT_BREAKERS, '}', ','];
const utf8Width = (ch) => 1 + [0x80, 0x800, 0x10000].filter((b) => ch.codePointAt(0) >= b).length;

class GlobSyntaxError extends Error {}

// gobwas/glob's syntax.Lexer over the pattern's characters; its offsets are UTF-8 byte offsets.
class Lexer {
  constructor(source) {
    this.chars = [...source];
    this.offsets = [0];
    for (const ch of this.chars) this.offsets.push(this.offsets[this.offsets.length - 1] + utf8Width(ch));
    this.i = 0;
    this.step = 0;
    this.err = null;
    this.tokens = [];
    this.terms = 0;
  }

  next() {
    while (this.err === null && this.tokens.length === 0) this.fetchItem();
    return this.err === null ? this.tokens.shift() : { type: 'error', data: this.err };
  }

  peek() {
    return this.i < this.chars.length ? this.chars[this.i] : EOF;
  }

  read() {
    const r = this.peek();
    this.step = r === EOF ? 0 : 1;
    this.i += this.step;
    return r;
  }

  unread() {
    this.i -= this.step;
  }

  push(type, data) {
    this.tokens.push({ type, data });
  }

  fetchItem() {
    const r = this.read();
    if (r === EOF) this.push('eof', '');
    else if (r === '{') {
      this.terms += 1;
      this.push('termsOpen', r);
    } else if (r === ',' && this.terms > 0) this.push('termSeparator', r);
    else if (r === '}' && this.terms > 0) {
      this.push('termsClose', r);
      this.terms -= 1;
    } else if (r === '[') {
      this.push('rangeOpen', r);
      this.fetchRange();
    } else if (r === '?') this.push('single', r);
    else if (r === '*') this.fetchStar();
    else {
      this.unread();
      this.fetchText(this.terms > 0 ? TERMS_BREAKERS : TEXT_BREAKERS);
    }
  }

  fetchStar() {
    if (this.read() === '*') this.push('super', '**');
    else {
      this.unread();
      this.push('any', '*');
    }
  }

  fetchRange() {
    const want = { hi: false, close: false, not: false };
    for (;;) {
      const r = this.read();
      if (r === EOF) {
        this.err = 'unexpected end of input';
        return;
      }
      if (want.close) {
        if (r === ']') this.push('rangeClose', r);
        else this.err = 'expected close range character';
        return;
      }
      this.rangePart(r, want);
    }
  }

  rangePart(r, want) {
    if (want.hi) {
      this.push('rangeHi', r);
      want.close = true;
    } else if (!want.not && r === '!') {
      this.push('not', r);
      want.not = true;
    } else if (this.peek() === '-') {
      this.i += 1;
      this.push('rangeLo', r);
      this.push('rangeBetween', '-');
      want.hi = true;
    } else {
      this.unread();
      this.fetchText([']']);
      want.close = true;
    }
  }

  fetchText(breakers) {
    let data = '';
    let escaped = false;
    for (;;) {
      const r = this.read();
      if (r === EOF) {
        if (escaped) this.err = 'trailing backslash';
        break;
      }
      if (!escaped && r === '\\') escaped = true;
      else if (!escaped && breakers.includes(r)) {
        this.unread();
        break;
      } else {
        escaped = false;
        data += r;
      }
    }
    if (data !== '') this.push('text', data);
  }
}

const fail = (lex, reason) => new GlobSyntaxError(`glob: syntax error at ${lex.offsets[lex.i]}: ${reason}`);

// gobwas/glob's parseRange, after the `[`: a range or set matcher.
function parseRange(lex) {
  const range = { not: false, lo: -1, hi: -1, chars: null };
  for (;;) {
    const token = lex.next();
    const { type, data } = token;
    if (type === 'eof') throw fail(lex, 'unclosed `[`');
    if (type === 'error') throw fail(lex, data);
    if (type === 'not') range.not = true;
    else if (type === 'rangeLo') range.lo = data.codePointAt(0);
    else if (type === 'rangeHi') {
      range.hi = data.codePointAt(0);
      if (range.hi < range.lo) throw fail(lex, 'range hi character is less than lo');
    } else if (type === 'text') range.chars = new Set([...data].map((ch) => ch.codePointAt(0)));
    else if (type === 'rangeClose') return closeRange(lex, range);
  }
}

function closeRange(lex, { not, lo, hi, chars }) {
  const isRange = lo >= 0 && hi >= 0;
  if ((chars !== null) === isRange) throw fail(lex, 'could not parse range');
  if (isRange) return { kind: 'one', test: (cp) => (cp >= lo && cp <= hi) !== not };
  return { kind: 'one', test: (cp) => chars.has(cp) !== not };
}

// The `,` of an alternative: the terms since the last opList become one sequence.
function separate(stack, operators) {
  const x = operators.pop();
  if (x.index === stack.length) stack.push({ kind: 'seq', items: [] });
  else stack.splice(x.index, stack.length, { kind: 'seq', items: stack.slice(x.index) });
  operators.push({ kind: 'list', index: stack.length });
}

// The `}`: the last alternative becomes one sequence, then the alternatives one choice.
function closeTerms(stack, operators) {
  for (;;) {
    const x = operators.pop();
    const items = stack.slice(x.index);
    stack.splice(x.index, stack.length, { kind: x.kind === 'terms' ? 'alt' : 'seq', items });
    if (x.kind === 'terms') return;
  }
}

// gobwas/glob's Compiler.Compile: the pattern's matcher tree.
function parseGlob(pattern, seps) {
  const notSep = (cp) => !seps.includes(cp);
  const stack = [];
  const operators = [];
  const lex = new Lexer(pattern);
  for (;;) {
    const { type, data } = lex.next();
    if (type === 'eof') break;
    if (type === 'error') throw fail(lex, data);
    if (type === 'single') stack.push({ kind: 'one', test: notSep });
    else if (type === 'text') stack.push({ kind: 'seq', items: [...data].map((ch) => literal(ch.codePointAt(0))) });
    else if (type === 'rangeOpen') stack.push(parseRange(lex));
    else if (type === 'any') stack.push({ kind: 'star', test: notSep });
    else if (type === 'super') stack.push({ kind: 'star', test: () => true });
    else if (type === 'termsOpen') {
      operators.push({ kind: 'terms', index: stack.length }, { kind: 'list', index: stack.length });
    } else if (type === 'termSeparator') separate(stack, operators);
    else closeTerms(stack, operators);
  }
  if (operators.length !== 0) throw fail(lex, 'unclosed `{`');
  return { kind: 'seq', items: stack };
}

const literal = (c) => ({ kind: 'one', test: (cp) => cp === c });

// The automaton's states: {test, out} reads one character, {eps} branches, {match} accepts.
function build(m, next, states) {
  const add = (state) => states.push(state) - 1;
  if (m.kind === 'one') return add({ test: m.test, out: next });
  if (m.kind === 'alt') return add({ eps: m.items.map((item) => build(item, next, states)) });
  if (m.kind === 'star') {
    const loop = add({ eps: [] });
    states[loop].eps = [add({ test: m.test, out: loop }), next];
    return loop;
  }
  let start = next;
  for (let i = m.items.length - 1; i >= 0; i -= 1) start = build(m.items[i], start, states);
  return start;
}

function closure(states, from) {
  const seen = new Set();
  const out = [];
  const visit = (s) => {
    if (seen.has(s)) return;
    seen.add(s);
    if (states[s].eps) states[s].eps.forEach(visit);
    else out.push(s);
  };
  from.forEach(visit);
  return out;
}

function compileGlob(pattern, seps) {
  const states = [{ match: true }];
  const start = build(parseGlob(pattern, seps), 0, states);
  return (text) => {
    let current = closure(states, [start]);
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      const stepped = current.filter((s) => states[s].test?.(cp)).map((s) => states[s].out);
      current = closure(states, stepped);
      if (current.length === 0) return false;
    }
    return current.includes(0);
  };
}

const cache = new Map();
const CACHE_SIZE = 100;

function delimitersOf(name, value) {
  if (value === null) return [];
  if (!isArray(value)) throw operandTypeError(name, 2, value, 'array', 'null');
  const runes = value.map((element) => {
    if (typeof element !== 'string') throw operandElementError(name, 2, value, element, 'string');
    const chars = [...element];
    if (chars.length !== 1) throw operandElementError(name, 2, value, element, 'rune');
    return chars[0].codePointAt(0);
  });
  return runes.length === 0 ? ['.'.codePointAt(0)] : runes;
}

defineBuiltin('glob.match', {
  fn: ([pattern, delimiters, match]) => {
    const NAME = 'glob.match';
    const glob = operandOf(NAME, 1, pattern, 'string');
    const seps = delimitersOf(NAME, delimiters);
    const text = operandOf(NAME, 3, match, 'string');
    const key = JSON.stringify([glob, seps]);
    let matcher = cache.get(key);
    if (matcher === undefined) {
      try {
        matcher = compileGlob(glob, seps);
      } catch (e) {
        if (e instanceof GlobSyntaxError) throw builtinError(NAME, e.message);
        throw e;
      }
      if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value);
      cache.set(key, matcher);
    }
    return matcher(text);
  },
});

defineBuiltin('glob.quote_meta', {
  fn: ([pattern]) =>
    [...operandOf('glob.quote_meta', 1, pattern, 'string')].map((ch) => (SPECIAL.has(ch) ? `\\${ch}` : ch)).join(''),
});
