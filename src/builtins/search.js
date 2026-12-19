// L059-search: contains, indexof, indexof_n, strings.count (code point indices). Its row is in DESIGN.md
// "Leaves".
//
// contains(s, substr) answers whether substr occurs in s. indexof answers the code point index of the first
// occurrence, or -1; indexof_n answers the code point indices of every occurrence, overlapping ones included;
// both refuse an empty substr with the eval_builtin_error `<name>: empty search character`. strings.count
// answers the number of non-overlapping occurrences, an empty substr counting one more than the code points,
// as Go's strings.Count does. Indices count code points, never UTF-16 units or bytes.

import { builtinError, operandOf } from '../core/operands.js';
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

function operands(name, [s, substr]) {
  operandOf(name, 1, s, 'string');
  operandOf(name, 2, substr, 'string');
  return [s, substr];
}

// The code point index of the occurrence starting at UTF-16 offset `at` in `s`.
function codePointIndex(s, at) {
  return [...s.slice(0, at)].length;
}

function occurrences(s, substr, overlapping) {
  const out = [];
  let from = 0;
  for (;;) {
    const at = s.indexOf(substr, from);
    if (at === -1) return out;
    out.push(codePointIndex(s, at));
    from = at + (overlapping ? 1 : substr.length);
  }
}

function contains(args) {
  const [s, substr] = operands('contains', args);
  return s.includes(substr);
}

function indexof(args) {
  const [s, substr] = operands('indexof', args);
  if (substr === '') throw builtinError('indexof', 'empty search character');
  const at = s.indexOf(substr);
  return num(at === -1 ? -1 : codePointIndex(s, at));
}

function indexofN(args) {
  const [s, substr] = operands('indexof_n', args);
  if (substr === '') throw builtinError('indexof_n', 'empty search character');
  return arrayOf(occurrences(s, substr, true).map((i) => num(i)));
}

function count(args) {
  const [s, substr] = operands('strings.count', args);
  if (substr === '') return num([...s].length + 1);
  return num(occurrences(s, substr, false).length);
}

defineBuiltin('contains', { fn: contains });
defineBuiltin('indexof', { fn: indexof });
defineBuiltin('indexof_n', { fn: indexofN });
defineBuiltin('strings.count', { fn: count });
