// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// array.slice follows OPA's clamping, not JavaScript's negative indexing: a start at or past the stop, or both
// indices negative, answers the empty array; otherwise the start is clamped up to 0 and the stop down to the
// array's length. The indices are integers (builtins.IntOperand's reading of a number of integer value).

import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber } from '../core/value.js';

function array(name, pos, value) {
  if (!isArray(value)) throw operandTypeError(name, pos, value, 'array');
  return value;
}

// The index of operand `pos`: OPA's IntOperand reads the number's text as util.Atoi64 does (digits, a sign,
// zeros after a decimal point, at most 19 characters after the sign, int64 range), so 1e0 and an index past
// int64 are the floating-point error, however integer their value.
function index(pos, value) {
  if (!isNumber(value)) throw operandTypeError('array.slice', pos, value, 'number');
  const text = value.text;
  const negative = text[0] === '-';
  const s = negative ? text.slice(1) : text;
  let past = false;
  let n = 0n;
  let ok = s.length > 0 && s.length <= 19;
  for (const ch of s) {
    if (ch === '.') {
      if (past) ok = false;
      past = true;
    } else if (ch < '0' || ch > '9') ok = false;
    else if (past) {
      if (ch !== '0') ok = false;
    } else n = BigInt.asIntN(64, n * 10n + BigInt(ch.charCodeAt(0) - 48));
  }
  if (!negative && n < 0n) ok = false;
  if (negative) {
    n = BigInt.asIntN(64, -n);
    if (n > 0n) ok = false;
  }
  if (!ok) throw operandError('array.slice', pos, 'must be integer number but got floating-point number');
  return n;
}

function slice([value, start, stop]) {
  const items = array('array.slice', 1, value);
  const length = BigInt(items.length);
  let from = index(2, start);
  // A start at or past the end answers the empty array before the stop is even read.
  if (from >= length) return arrayOf([]);
  let to = index(3, stop);
  if (to < 0n) to = 0n;
  else if (to > length) to = length;
  if (from < 0n) from = 0n;
  else if (from > to) from = to;
  return arrayOf(items.slice(Number(from), Number(to)));
}

defineBuiltin('array.concat', {
  fn: ([a, b]) => arrayOf([...array('array.concat', 1, a), ...array('array.concat', 2, b)]),
});
defineBuiltin('array.slice', { fn: slice });
