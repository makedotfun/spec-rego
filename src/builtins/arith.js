// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the
// text of a result. Its row is in DESIGN.md "Leaves".
//
// OPA's arithmetic (topdown/arithmetic.go over math/big): plus, minus and mul of two integers are exact
// big-integer operations; every other operation computes in a 64-bit binary float (arith/float.js), as
// division always does. A result that is integer-valued prints as the shortest decimal reading back as
// the same float; any other result is rounded to a float64 first. `minus` on two sets is set difference.
// Operand failures are OPA's: a wrong operand type is eval_type_error in OPA's words, division by zero
// and a bad remainder are eval_builtin_error.
//
// L005-eval answers these five names inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a
// stopgap until this leaf lands; that stopgap leaves set difference undefined and answers wrong operands
// with undefined instead of OPA's errors. Registering the table entries alone would never be reached,
// so this module also retires the five names from SIMPLE_BUILTINS, as L015-compare does: from then on
// the evaluator's builtin-table path calls the functions below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { decimalOf, isInteger, num } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isSet, setOf } from '../core/value.js';
import { addF, divF, mulF, prec64Of, subF, textOfF } from './arith/float.js';

for (const name of ['plus', 'minus', 'mul', 'div', 'rem']) SIMPLE_BUILTINS.delete(name);

// The exact bigint of an integer-valued number, or null past ten million digits (no case reaches it;
// the 64-bit path then answers, as it does for any other operand pair). The cap keeps an operand
// arriving with a huge exponent (1e1000000 through input or data) on the exact path OPA takes,
// instead of falling back to the 64-bit path and printing its shortest float text.
function intOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return 0n;
  const t = d.exp - BigInt(d.digits.length);
  if (t < 0n || d.exp > 10000000n) return null;
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** t;
}

function exactInts(a, b) {
  if (!isInteger(a) || !isInteger(b)) return null;
  const x = intOf(a);
  const y = intOf(b);
  return x === null || y === null ? null : [x, y];
}

/** add(a, b): the RegoNumber a + b. */
export function add(a, b) {
  const ints = exactInts(a, b);
  if (ints !== null) return num(ints[0] + ints[1]);
  return num(textOfF(addF(prec64Of(a), prec64Of(b))));
}

/** subtract(a, b): the RegoNumber a - b. */
export function subtract(a, b) {
  const ints = exactInts(a, b);
  if (ints !== null) return num(ints[0] - ints[1]);
  return num(textOfF(subF(prec64Of(a), prec64Of(b))));
}

/** multiply(a, b): the RegoNumber a * b. */
export function multiply(a, b) {
  const ints = exactInts(a, b);
  if (ints !== null) return num(ints[0] * ints[1]);
  return num(textOfF(mulF(prec64Of(a), prec64Of(b))));
}

/** divide(a, b): the RegoNumber a / b; throws div's errors. */
export function divide(a, b) {
  if (decimalOf(b).sign === 0) throw builtinError('div', 'divide by zero');
  return num(textOfF(divF(prec64Of(a), prec64Of(b))));
}

function minusValue(a, b) {
  if (isSet(a)) {
    operandOf('minus', 2, b, 'set');
    return setOf(a.values().filter((v) => !b.has(v)));
  }
  if (isNumber(a)) {
    operandOf('minus', 2, b, 'number');
    return subtract(a, b);
  }
  throw operandTypeError('minus', 1, a, 'number', 'set');
}

function remValue(a, b) {
  operandOf('rem', 1, a, 'number');
  operandOf('rem', 2, b, 'number');
  if (!isInteger(a) || !isInteger(b)) throw builtinError('rem', 'modulo on floating-point number');
  const x = intOf(a);
  const y = intOf(b);
  if (y === 0n) throw builtinError('rem', 'modulo by zero');
  if (x === null || y === null) {
    // Past a million digits the exact remainder is still a bigint remainder of the decimal digits.
    const dx = decimalOf(a);
    const dy = decimalOf(b);
    const bx = BigInt(dx.sign) * BigInt(dx.digits) * 10n ** (dx.exp - BigInt(dx.digits.length));
    const by = BigInt(dy.sign) * BigInt(dy.digits) * 10n ** (dy.exp - BigInt(dy.digits.length));
    return num(bx % by);
  }
  return num(x % y);
}

defineBuiltin('plus', {
  fn: ([a, b]) => {
    operandOf('plus', 1, a, 'number');
    operandOf('plus', 2, b, 'number');
    return add(a, b);
  },
});
defineBuiltin('minus', { fn: ([a, b]) => minusValue(a, b) });
defineBuiltin('mul', {
  fn: ([a, b]) => {
    operandOf('mul', 1, a, 'number');
    operandOf('mul', 2, b, 'number');
    return multiply(a, b);
  },
});
defineBuiltin('div', {
  fn: ([a, b]) => {
    operandOf('div', 1, a, 'number');
    operandOf('div', 2, b, 'number');
    return divide(a, b);
  },
});
defineBuiltin('rem', { fn: ([a, b]) => remValue(a, b) });
