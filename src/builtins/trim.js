// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (Go's unicode.IsSpace).
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';

const SPACE = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003,
  0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);

function trimBy(s, pred, left, right) {
  const chars = [...s];
  let lo = 0;
  let hi = chars.length;
  while (left && lo < hi && pred(chars[lo])) lo++;
  while (right && hi > lo && pred(chars[hi - 1])) hi--;
  return chars.slice(lo, hi).join('');
}

function cutset(name, s, cut, left, right) {
  operandOf(name, 1, s, 'string');
  operandOf(name, 2, cut, 'string');
  const set = new Set([...cut]);
  return trimBy(s, (ch) => set.has(ch), left, right);
}

defineBuiltin('trim', { fn: ([s, cut]) => cutset('trim', s, cut, true, true) });
defineBuiltin('trim_left', { fn: ([s, cut]) => cutset('trim_left', s, cut, true, false) });
defineBuiltin('trim_right', { fn: ([s, cut]) => cutset('trim_right', s, cut, false, true) });
defineBuiltin('trim_prefix', {
  fn: ([s, p]) => {
    operandOf('trim_prefix', 1, s, 'string');
    operandOf('trim_prefix', 2, p, 'string');
    return s.startsWith(p) ? s.slice(p.length) : s;
  },
});
defineBuiltin('trim_suffix', {
  fn: ([s, p]) => {
    operandOf('trim_suffix', 1, s, 'string');
    operandOf('trim_suffix', 2, p, 'string');
    return p !== '' && s.endsWith(p) ? s.slice(0, s.length - p.length) : s;
  },
});
defineBuiltin('trim_space', {
  fn: ([s]) => {
    operandOf('trim_space', 1, s, 'string');
    return trimBy(s, (ch) => SPACE.has(ch.codePointAt(0)), true, true);
  },
});
