// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the
// text of a result. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/arithmetic.go runs each operation in the narrowest form that holds both operands exactly: integers
// (an int, then a big.Int: plus, minus and mul are exact on any integers, div only when the divisor divides the
// dividend, rem only exists there), else math/big Floats of 64 bits, whose result prints as Float.Text
// (builtins.FloatToNumber). arith/float.js is that Float, arith/ftoa.js its text. `-` on two sets is their
// difference. Unary minus on a ref is the parser's `minus(0, x)`.
//
// L005-eval answers these five names inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) until this leaf
// lands, without OPA's errors and texts; as L015-compare did, this module retires them there, so the evaluator's
// builtin-table path (output argument, strict errors) calls the functions below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num, toBigInt } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isSet, setOf } from '../core/value.js';
import { addFloat, floatOfText, isIntFloat, mulFloat, quoFloat, subFloat } from './arith/float.js';
import { floatText } from './arith/ftoa.js';

const NAMES = ['plus', 'minus', 'mul', 'div', 'rem'];
for (const name of NAMES) SIMPLE_BUILTINS.delete(name);

const SMALL_MIN = -(2n ** 31n);
const SMALL_MAX = 2n ** 31n - 1n;
const PLAIN_INTEGER = /^-?[0-9]+$/;

/** The integer of `n` when its text is a plain integer in the int32 window (OPA's smallInt), else null. */
function smallOf(n) {
  if (!PLAIN_INTEGER.test(n.text)) return null;
  const i = BigInt(n.text);
  return i >= SMALL_MIN && i <= SMALL_MAX ? i : null;
}

/** The Float result's number: its text, 'f' when integral and 'g' otherwise. */
function numberOfFloat(f) {
  return num(floatText(f, isIntFloat(f)));
}

const failure = (message) => ({ failure: message });

/**
 * One operation over two numbers, as OPA's arithOp.eval: `small` on int32 integers (answers a bigint, null to go on,
 * or a failure), `exact` on integers of any size (or null), `float` on 64-bit Floats (or null: `noFloat` fails).
 */
function evalOp(op, a, b) {
  const x = smallOf(a);
  const y = smallOf(b);
  if (x !== null && y !== null) {
    const r = op.small(x, y);
    if (r !== null) return r;
  }
  if (op.exact !== null) {
    const i = toBigInt(a);
    const j = toBigInt(b);
    if (i !== null && j !== null) return op.exact(i, j);
  }
  if (op.float === null) return failure(op.noFloat);
  return op.float(floatOfText(a.text), floatOfText(b.text));
}

const DIV_ZERO = 'divide by zero';
const REM_ZERO = 'modulo by zero';

const OPS = {
  plus: { small: (x, y) => x + y, exact: (x, y) => x + y, float: (x, y) => addFloat(x, y, 64) },
  minus: { small: (x, y) => x - y, exact: (x, y) => x - y, float: (x, y) => subFloat(x, y, 64) },
  mul: { small: (x, y) => x * y, exact: (x, y) => x * y, float: (x, y) => mulFloat(x, y, 64) },
  div: {
    small: (x, y) => {
      if (y === 0n) return failure(DIV_ZERO);
      return x !== 0n && x % y === 0n ? x / y : null;
    },
    exact: null,
    float: (x, y) => (y.mant === 0n ? failure(DIV_ZERO) : quoFloat(x, y, 64)),
  },
  rem: {
    small: (x, y) => (y === 0n ? failure(REM_ZERO) : x % y),
    exact: (x, y) => (y === 0n ? failure(REM_ZERO) : x % y),
    float: null,
    noFloat: 'modulo on floating-point number',
  },
};

/** The number `name` answers for the numbers a and b; throws its eval_builtin_error. */
function arith(name, a, b) {
  const r = evalOp(OPS[name], a, b);
  if (typeof r === 'bigint') return num(r);
  if (r.failure !== undefined) throw builtinError(name, r.failure);
  return numberOfFloat(r);
}

/** The builtin `name` over two number operands (OPA's arithOp.builtin). */
const numeric = (name) => ([a, b]) => arith(name, operandOf(name, 1, a, 'number'), operandOf(name, 2, b, 'number'));

/** minus: numbers subtract, sets differ (OPA's builtinMinus, its operand errors in its order). */
function minus([a, b]) {
  if (isNumber(a) && isNumber(b)) return arith('minus', a, b);
  if (isSet(a) && isSet(b)) return setOf(a.values().filter((v) => !b.has(v)));
  if (!isNumber(a) && !isSet(a)) throw operandTypeError('minus', 1, a, 'number', 'set');
  if (isNumber(b)) throw operandTypeError('minus', 2, b, 'set');
  throw operandTypeError('minus', 2, b, 'number');
}

defineBuiltin('plus', { fn: numeric('plus') });
defineBuiltin('minus', { fn: minus });
defineBuiltin('mul', { fn: numeric('mul') });
defineBuiltin('div', { fn: numeric('div') });
defineBuiltin('rem', { fn: numeric('rem') });

// add(a, b): the RegoNumber a + b.
export function add(a, b) {
  return arith('plus', a, b);
}

// subtract(a, b): the RegoNumber a - b.
export function subtract(a, b) {
  return arith('minus', a, b);
}

// multiply(a, b): the RegoNumber a * b.
export function multiply(a, b) {
  return arith('mul', a, b);
}

// divide(a, b): the RegoNumber a / b; throws div's errors.
export function divide(a, b) {
  return arith('div', a, b);
}
