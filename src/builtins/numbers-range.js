// L040-numbers-range: numbers.range, numbers.range_step. Its row is in DESIGN.md "Leaves".
//
// Both ends and the step are integers of any size, read as OPA's builtins.BigIntOperand reads them (1.0 and 1e3
// are integers, 3.14 is the eval_type_error "operand <pos> must be integer number but got floating-point
// number"). The range runs from the first end toward the second, inclusive, by the step (1 for numbers.range);
// range_step's step must be positive, whatever the direction, or it is the eval_builtin_error whose message
// repeats the name ("numbers.range_step: numbers.range_step: step must be a positive integer"), as OPA's own
// error already carries the prefix its handler adds again.

import { num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber } from '../core/value.js';

// The bigint of operand `pos` of `name`, or OPA's type error for it.
function integer(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'integer');
  const n = toBigInt(value);
  if (n === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return n;
}

function range(name, args) {
  const start = integer(name, 1, args[0]);
  const stop = integer(name, 2, args[1]);
  const step = name === 'numbers.range' ? 1n : integer(name, 3, args[2]);
  if (step <= 0n) throw builtinError(name, `${name}: step must be a positive integer`);
  const out = [];
  if (start <= stop) {
    for (let i = start; i <= stop; i += step) out.push(num(i));
  } else {
    for (let i = start; i >= stop; i -= step) out.push(num(i));
  }
  return arrayOf(out);
}

defineBuiltin('numbers.range', { fn: (args) => range('numbers.range', args) });
defineBuiltin('numbers.range_step', { fn: (args) => range('numbers.range_step', args) });
