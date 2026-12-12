// L055-concat-split: concat, split, strings.split_n.
import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandElementError, operandError } from '../core/operands.js';
import { arrayOf, RegoSet } from '../core/value.js';
import { isInteger, toBigInt } from '../core/number.js';

function splitAll(s, delim) {
  if (delim === '') return [...s];
  return s.split(delim);
}

defineBuiltin('concat', {
  fn: ([delim, coll]) => {
    operandOf('concat', 1, delim, 'string');
    operandOf('concat', 2, coll, 'array', 'set');
    const items = coll instanceof RegoSet ? coll.values() : coll;
    for (const el of items) {
      if (typeof el !== 'string') throw operandElementError('concat', 2, coll, el, 'string');
    }
    return items.join(delim);
  },
});

defineBuiltin('split', {
  fn: ([s, delim]) => {
    operandOf('split', 1, s, 'string');
    operandOf('split', 2, delim, 'string');
    return arrayOf(splitAll(s, delim));
  },
});

defineBuiltin('strings.split_n', {
  fn: ([s, delim, n]) => {
    operandOf('strings.split_n', 1, s, 'string');
    operandOf('strings.split_n', 2, delim, 'string');
    operandOf('strings.split_n', 3, n, 'number');
    if (!isInteger(n)) {
      throw operandError('strings.split_n', 3, 'must be integer number but got floating-point number');
    }
    const parts = splitAll(s, delim);
    const k = toBigInt(n);
    // A count beyond the parts (or beyond exact range) keeps everything on that side.
    if (k === null) return arrayOf(parts);
    if (k === 0n) return arrayOf([]);
    if (k > 0n) return arrayOf(k >= BigInt(parts.length) ? parts : parts.slice(0, Number(k)));
    const m = -k;
    return arrayOf(m >= BigInt(parts.length) ? parts : parts.slice(parts.length - Number(m)));
  },
});
