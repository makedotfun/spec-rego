// L059-search: contains, indexof, indexof_n, strings.count (code point indices).
import { defineBuiltin } from '../core/registry.js';
import { operandOf, builtinError } from '../core/operands.js';
import { arrayOf } from '../core/value.js';
import { num } from '../core/number.js';

const runeCount = (s) => [...s].length;
// Code point index of the UTF-16 offset `at` in `s`.
const runeIndex = (s, at) => [...s.slice(0, at)].length;

function operands(name, s, sub) {
  operandOf(name, 1, s, 'string');
  operandOf(name, 2, sub, 'string');
}

defineBuiltin('contains', {
  fn: ([s, sub]) => {
    operands('contains', s, sub);
    return s.includes(sub);
  },
});
defineBuiltin('indexof', {
  fn: ([s, sub]) => {
    operands('indexof', s, sub);
    if (sub === '') throw builtinError('indexof', 'empty search character');
    const at = s.indexOf(sub);
    return num(at < 0 ? -1 : runeIndex(s, at));
  },
});
defineBuiltin('indexof_n', {
  fn: ([s, sub]) => {
    operands('indexof_n', s, sub);
    if (sub === '') throw builtinError('indexof_n', 'empty search character');
    const out = [];
    let from = 0;
    for (;;) {
      const at = s.indexOf(sub, from);
      if (at < 0) break;
      out.push(num(runeIndex(s, at)));
      from = at + sub.length;
    }
    return arrayOf(out);
  },
});
defineBuiltin('strings.count', {
  fn: ([s, sub]) => {
    operands('strings.count', s, sub);
    if (sub === '') return num(runeCount(s) + 1);
    let count = 0;
    let from = 0;
    for (;;) {
      const at = s.indexOf(sub, from);
      if (at < 0) break;
      count++;
      from = at + sub.length;
    }
    return num(count);
  },
});
