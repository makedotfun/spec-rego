// L073. Parse groups with an explicit stack. Only capture and operator nodes count toward
// the depth budget. A counted repeat carries the maximum product on any live downward path.
// Syntax, limits and diagnostics from regexp/syntax/parse.go, Copyright 2011 The Go Authors,
// All rights reserved. BSD-3-Clause.

import { digit, literal, literalKey, word } from './classes.js';
import { bracket, escapedClass, escapedRune, scanner } from './scanner.js';
import { checked, combine, leaf } from './shape.js';

const frame = (flags, cap = 0) => ({ parts: [], choices: [], flags, cap });
function finish(s, current) {
  current.choices.push(combine(s, 'seq', current.parts));
  const sub = combine(s, 'alt', current.choices);
  if (!current.cap) return sub;
  return checked(s, {
    op: 'cap', index: current.cap, sub, height: sub.height + 1, size: sub.size + 2, copies: sub.copies,
  });
}

function captureName(s, start) {
  const end = s.source.indexOf('>', s.i);
  if (end === -1) s.fail('ErrInvalidNamedCapture', s.span(start));
  const name = s.span(s.i, end);
  s.i = end + 1;
  if (!name || ![...name].every(word)) s.fail('ErrInvalidNamedCapture', s.source.slice(start, s.i));
  return name;
}

function modifiers(s, start) {
  const flags = new Set(s.flags);
  let disable = false;
  let seen = false;
  while (s.i < s.source.length) {
    const c = s.take();
    if ('imsU'.includes(c)) {
      if (disable) flags.delete(c);
      else flags.add(c);
      seen = true;
    } else if (c === '-' && !disable) {
      disable = true;
      seen = false;
    } else if ((c === ':' || c === ')') && (!disable || seen)) {
      const group = c === ':' ? frame(s.flags) : null;
      s.flags = flags;
      return group;
    } else break;
  }
  s.fail('ErrInvalidPerlOp', s.source.slice(start, s.i));
}

function open(s) {
  const at = s.i - 1;
  let name = '';
  if (s.drop('?')) {
    if ((s.i + 2 < s.source.length && s.drop('P<')) || (s.i + 1 < s.source.length && s.drop('<'))) {
      name = captureName(s, at);
    } else return modifiers(s, at);
  }
  return frame(s.flags, s.names.push(name) - 1);
}

function decimal(s) {
  const start = s.i;
  if (!digit(s.source[start])) return null;
  if (s.source[start] === '0' && digit(s.source[start + 1])) return null;
  while (digit(s.source[s.i])) s.i++;
  return Number(s.source.slice(start, s.i));
}

function bounds(s, at) {
  const min = decimal(s);
  let max = min;
  if (s.drop(',')) max = s.source[s.i] === '}' ? Infinity : decimal(s);
  if (min === null || max === null || !s.drop('}')) {
    s.i = at + 1;
    return;
  }
  if (min > 1000 || max < min || (max > 1000 && s.source[s.i - 2] !== ',')) {
    s.fail('ErrInvalidRepeatSize', s.source.slice(at, s.i));
  }
  return [min, max];
}

function repeat(s, parts, at, token, last) {
  const pair = token === '{' ? bounds(s, at) : [Number(token === '+'), token === '?' ? 1 : Infinity];
  if (!pair) {
    pushLiteral(s, parts, '{');
    return;
  }
  const lazy = s.drop('?') !== s.flags.has('U');
  if (last !== undefined) s.fail('ErrInvalidRepeatOp', s.source.slice(last, s.i));
  const sub = parts.pop();
  if (!sub) s.fail('ErrMissingRepeatArgument', s.source.slice(at, s.i));
  const [min, max] = pair;
  const factor = max === Infinity ? min : max;
  const size = max === Infinity ? (min ? min * sub.size + 1 : sub.size + 2) : max * sub.size + max - min;
  const copies = max === 0 ? 1 : Math.max(factor, 1) * sub.copies;
  const node = { op: 'repeat', min, max, lazy, sub, height: sub.height + 1, size: Math.max(1, size), copies };
  parts.push(checked(s, node));
  if (copies > 1000) s.fail('ErrInvalidRepeatSize', s.source.slice(at, s.i));
  return at;
}

function pushLiteral(s, parts, ch) {
  const fold = s.flags.has('i');
  s.runes++;
  parts.push(checked(s, leaf({ op: 'literal', key: literalKey(ch, fold), fold, test: literal(ch, fold) })));
}

function pushClass(s, parts, at, cls) {
  s.runes += cls.runes;
  const op = cls.simple ? 'literal' : 'rune';
  const key = cls.simple ? literalKey(cls.simple.ch, cls.simple.fold) : Number(s.flags.has('i')) + s.source.slice(at, s.i);
  parts.push(checked(s, leaf({ op, key, ranges: !cls.simple, test: cls.test, ...cls.simple })));
}

function backslash(s, parts) {
  if (s.drop('Q')) {
    while (s.i < s.source.length && !s.drop('\\E')) pushLiteral(s, parts, s.take());
  } else if ('AbBz'.includes(s.source[s.i])) {
    parts.push(leaf({ op: 'assert', kind: s.take() }));
  } else {
    const at = s.i - 1;
    const cls = escapedClass(s);
    if (cls) pushClass(s, parts, at, cls);
    else pushLiteral(s, parts, escapedRune(s));
  }
}

function atom(s, parts, token) {
  if (token === '\\') backslash(s, parts);
  else if (token === '[') pushClass(s, parts, s.i - 1, bracket(s));
  else if (token === '.') {
    const all = s.flags.has('s');
    parts.push(leaf({ op: 'rune', key: all ? 'any' : 'dot', test: c => all || c !== '\n' }));
  } else if (token === '^' || token === '$') {
    const kind = s.flags.has('m') ? token : token === '^' ? 'A' : 'z';
    parts.push(leaf({ op: 'assert', kind }));
  } else pushLiteral(s, parts, token);
}

export function parse(source, name) {
  const s = scanner(source, name);
  s.runes = 0;
  const stack = [];
  let current = frame(s.flags);
  let last;
  while (s.i < source.length) {
    const at = s.i;
    const token = s.take();
    if ('*+?{'.includes(token)) {
      last = repeat(s, current.parts, at, token, last);
      continue;
    }
    last = undefined;
    if (token === '(') {
      const group = open(s);
      if (group) {
        stack.push(current);
        current = group;
      }
    } else if (token === ')') {
      const node = finish(s, current);
      if (!stack.length) s.fail('ErrUnexpectedParen');
      s.flags = current.flags;
      current = stack.pop();
      current.parts.push(node);
    } else if (token === '|') {
      current.choices.push(combine(s, 'seq', current.parts));
      current.parts = [];
    } else atom(s, current.parts, token);
  }
  const root = finish(s, current);
  if (stack.length) s.fail('ErrMissingParen');
  return { root, names: Object.freeze(s.names) };
}
