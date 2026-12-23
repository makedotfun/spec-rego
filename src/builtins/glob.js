// L079-glob. Behavior checked against OPA 1.23.0 (The OPA Authors)
// and github.com/gobwas/glob v1.1.0. A small non-recursive state machine
// keeps nested choices symbolic. No alternatives are expanded into patterns.
import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const MATCH = 'glob.match';
const QUOTE = 'glob.quote_meta';
const META = new Set('*?\\[]{}');

function separators(list) {
  operandOf(MATCH, 2, list, 'array', 'null');
  if (list === null) return new Set();
  if (list.length === 0) return new Set(['.']);
  for (const s of list) {
    if (typeof s !== 'string') throw operandElementError(MATCH, 2, list, s, 'string');
    if ([...s].length !== 1) throw operandElementError(MATCH, 2, list, s, 'rune');
  }
  return new Set(list);
}

function width(s) {
  const cp = s.codePointAt(0);
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  return cp <= 0xffff ? 3 : 4;
}

// Syntax diagnostics count bytes already consumed, not UTF-16 code units.
function cursor(pattern) {
  const runes = [...pattern];
  let offset = 0;
  let at = 0;
  function fail(reason) {
    throw builtinError(MATCH, 'glob: syntax error at ' + offset + ': ' + reason);
  }
  function take(reason = 'unexpected end of input') {
    if (at === runes.length) fail(reason);
    const s = runes[at++];
    offset += width(s);
    return s;
  }
  return { take, fail, peek: (n = 0) => runes[at + n] };
}

function literal(scan) {
  const ch = scan.take();
  return ch === '\\' ? scan.take() : ch;
}

// A class is either a single interval or an escaped list of individual
// characters. Separators constrain stars and question marks, never a class.
function readClass(scan) {
  const exclude = scan.peek() === '!';
  if (exclude) scan.take();
  if (scan.peek(1) === '-') {
    const lo = scan.take().codePointAt(0);
    scan.take();
    const hi = scan.take().codePointAt(0);
    if (scan.take() !== ']') scan.fail('expected close range character');
    if (lo > hi) scan.fail('range hi character is less than lo');
    return (ch) => {
      const c = ch.codePointAt(0);
      return (lo <= c && c <= hi) !== exclude;
    };
  }
  const letters = new Set();
  while (scan.peek() !== ']') letters.add(literal(scan));
  scan.take();
  if (letters.size === 0) scan.fail('could not parse range');
  return (ch) => letters.has(ch) !== exclude;
}

const accept = () => true;
const state = () => ({ jump: [], test: null, next: null });

function readAtom(scan, from, single) {
  const ch = scan.take();
  const to = state();
  if (ch === '*') {
    const across = scan.peek() === '*';
    if (across) scan.take();
    // Zero characters goes straight on. A match stays at the same state.
    from.jump.push(to);
    from.test = across ? accept : single;
    from.next = from;
    return to;
  }
  from.next = to;
  if (ch === '?') from.test = single;
  else if (ch === '[') from.test = readClass(scan);
  else {
    const text = ch === '\\' ? scan.take('trailing backslash') : ch;
    from.test = (s) => s === text;
  }
  return to;
}

function compile(pattern, seps) {
  const scan = cursor(pattern);
  const single = (s) => !seps.has(s);
  const start = state();
  const stack = [];
  let at = start;
  while (scan.peek() !== undefined) {
    const ch = scan.peek();
    if (ch === '{') {
      scan.take();
      stack.push({ start: at, end: state() });
      at = state();
      stack.at(-1).start.jump.push(at);
    } else if (stack.length && (ch === ',' || ch === '}')) {
      scan.take();
      const group = stack.at(-1);
      at.jump.push(group.end);
      if (ch === '}') at = stack.pop().end;
      else {
        at = state();
        group.start.jump.push(at);
      }
    } else at = readAtom(scan, at, single);
  }
  if (stack.length) scan.fail('unclosed `{`');
  return { start, end: at };
}

// Set iteration visits newly inserted states. Each node is expanded at
// most once at a given input position, even for empty or nested branches.
function close(active) {
  for (const node of active) {
    for (const dest of node.jump) active.add(dest);
  }
  return active;
}

function matches({ start, end }, input) {
  let live = close(new Set([start]));
  let next = new Set();
  for (const ch of input) {
    next.clear();
    for (const node of live) {
      if (node.test && node.test(ch)) next.add(node.next);
    }
    if (!next.size) return false;
    const prev = live;
    live = close(next);
    next = prev;
  }
  return live.has(end);
}

function match([raw, delimiters, value]) {
  const pattern = operandOf(MATCH, 1, raw, 'string');
  const seps = separators(delimiters);
  const text = operandOf(MATCH, 3, value, 'string');
  return matches(compile(pattern, seps), text);
}

function quote([value]) {
  let result = '';
  for (const ch of operandOf(QUOTE, 1, value, 'string')) {
    if (META.has(ch)) result += '\\';
    result += ch;
  }
  return result;
}

defineBuiltin(MATCH, { fn: match });
defineBuiltin(QUOTE, { fn: quote });
