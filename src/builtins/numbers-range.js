// L040-numbers-range: numbers.range, numbers.range_step. Its row is in DESIGN.md "Leaves".
//
// Both answer the inclusive range of integers from the start to the stop: ascending by one (or by the step)
// when the start is at or below the stop, descending by the same amount when it is above, so
// numbers.range(2, -3) is [2, 1, 0, -1, -2, -3], numbers.range(0, 0) is [0], and a step that does not land on
// the stop stops short of it (numbers.range_step(2, 5, 2) is [2, 4]). The step is a magnitude, never a
// direction: it must be a positive integer, and a zero or negative one is an eval_builtin_error
// (`numbers.range_step: step must be a positive integer`), whatever the direction of the range.
//
// Operands are big integers, as OPA's BigIntOperand reads them (topdown/builtins): an integer value in any
// spelling (`2`, `2.0`, `1e3`) is exact however many digits it has, so a range past 2^53 and a step of twenty
// digits keep every digit, and each element is written as a plain integer. A non-number operand is refused
// with eval_type_error naming the position, and a number that is not an integer as a floating-point number
// (`numbers.range: operand 1 must be integer number but got floating-point number`); whether an error stops
// the query or only leaves the call undefined is the evaluator's business (DESIGN.md "Builtin errors").

import { num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber } from '../core/value.js';

// The integer operand at `pos` as a bigint, or the eval_type_error OPA's BigIntOperand raises for it: a plain
// integer literal exactly, a fraction or exponent form of an integer value through toBigInt, else refused.
function integerOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const n = /^-?[0-9]+$/.test(value.text) ? BigInt(value.text) : toBigInt(value);
  if (n === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return n;
}

function range(name, args, stepped) {
  const start = integerOperand(name, 1, args[0]);
  const stop = integerOperand(name, 2, args[1]);
  const step = stepped ? integerOperand(name, 3, args[2]) : 1n;
  if (step <= 0n) throw builtinError(name, 'step must be a positive integer');
  const delta = start <= stop ? step : -step;
  const out = [];
  for (let x = start; delta > 0n ? x <= stop : x >= stop; x += delta) out.push(num(x));
  return arrayOf(out);
}

defineBuiltin('numbers.range', { fn: (args) => range('numbers.range', args, false) });
defineBuiltin('numbers.range_step', { fn: (args) => range('numbers.range_step', args, true) });
