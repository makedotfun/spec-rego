// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves".
//
// OPA's string builtins (topdown/builtins.go builtinConcat, builtinSplit, builtinStringsSplitN, over Go's
// strings.Join and strings.Split): concat joins an array's strings in order, or a set's strings in the total
// order of values, with the delimiter between them; split cuts a string at every delimiter, the empty
// delimiter cutting between code points; strings.split_n is OPA's own reading, not Go's SplitN: the string
// is split everywhere and n keeps the first n pieces, a negative n the last |n| pieces, zero the empty array.

import { toBigInt } from '../core/number.js';
import { operandElementError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isString } from '../core/value.js';

function concat([delim, xs]) {
  operandOf('concat', 1, delim, 'string');
  operandOf('concat', 2, xs, 'array', 'set');
  const items = isArray(xs) ? xs : xs.values();
  for (const v of items) {
    if (!isString(v)) throw operandElementError('concat', 2, xs, v, 'string');
  }
  return items.join(delim);
}

function splitAll(s, delim) {
  if (delim === '') return [...s];
  const parts = [];
  let rest = s;
  for (;;) {
    const at = rest.indexOf(delim);
    if (at === -1) break;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at + delim.length);
  }
  parts.push(rest);
  return parts;
}

function split([s, delim]) {
  operandOf('split', 1, s, 'string');
  operandOf('split', 2, delim, 'string');
  return arrayOf(splitAll(s, delim));
}

function splitN([s, delim, n]) {
  operandOf('strings.split_n', 1, s, 'string');
  operandOf('strings.split_n', 2, delim, 'string');
  operandOf('strings.split_n', 3, n, 'number');
  const count = toBigInt(n);
  if (count === null) throw operandError('strings.split_n', 3, 'must be int');
  const parts = splitAll(s, delim);
  if (count === 0n) return arrayOf([]);
  if (count > 0n) return arrayOf(parts.slice(0, Number(count)));
  return arrayOf(parts.slice(Number(count)));
}

defineBuiltin('concat', { fn: concat });
defineBuiltin('split', { fn: split });
defineBuiltin('strings.split_n', { fn: splitN });
