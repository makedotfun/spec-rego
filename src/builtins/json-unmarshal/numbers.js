// L067-json-unmarshal: the numbers OPA v1.23.0 refuses in a decoded text (ast.NumberChecked). Only a number written
// with an exponent is looked at, and only when the exponent is not small for sure (its position plus its magnitude
// over 25000). Such a number is read as Go's big.Float reads it: "invalid float" when the binary exponent of the
// written mantissa times the power of ten leaves the int32 range, else "number too big" when the value's binary
// exponent is beyond +-100000 (a value below big.Float's smallest exponent is zero, and passes).

import { RegoNumber } from '../../core/number.js';
import { RegoObject } from '../../core/value.js';
import { GoJsonError } from './scan.js';

const SMALL = 25000n;
const MAX_BINARY = 100000;
const INT32_MIN = -2147483648n;
const INT32_MAX = 2147483647n;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;
const LOG2_10 = Math.log2(10);

// log2 of the positive integer `m`, of `bits` binary digits.
function log2(m, bits) {
  if (bits <= 53) return Math.log2(Number(m));
  return bits - 53 + Math.log2(Number(m >> BigInt(bits - 53)));
}

// Whether the exponent `exp` at index `at` is small for sure (Go: strconv.Atoi succeeds, at + max(exp, -exp) <= 25000;
// -2^63 keeps its sign there).
function small(exp, at) {
  if (exp < INT64_MIN || exp > INT64_MAX) return false;
  const size = exp < 0n && exp !== INT64_MIN ? -exp : exp;
  return BigInt(at) + size <= SMALL;
}

// What big.Float makes of mantissa * 10^exp: null, 'invalid float' or 'number too big'.
function floatProblem(mantissa, exp) {
  const [whole, fraction = ''] = mantissa.replace('-', '').split('.');
  const m = BigInt(whole + fraction);
  if (m === 0n) return null;
  const bits = m.toString(2).length;
  const tens = exp - BigInt(fraction.length);
  const exp2 = BigInt(bits) + tens;
  if (exp2 < INT32_MIN || exp2 > INT32_MAX) return 'invalid float';
  const binary = Math.floor(log2(m, bits) + Number(tens) * LOG2_10) + 1;
  if (binary < Number(INT32_MIN)) return null;
  return binary > MAX_BINARY || binary < -MAX_BINARY ? 'number too big' : null;
}

/** Why OPA refuses the JSON number `text` (null: it does not). */
export function numberProblem(text) {
  const at = text.search(/[eE]/);
  if (at < 0) return null;
  const exp = BigInt(text.slice(at + 1));
  return small(exp, at) ? null : floatProblem(text.slice(0, at), exp);
}

/** Throws GoJsonError at the first number of `value` OPA refuses (arrays in order, objects by key). */
export function checkNumbers(value) {
  const todo = [value];
  while (todo.length > 0) {
    const v = todo.pop();
    if (v instanceof RegoNumber) {
      const problem = numberProblem(v.text);
      if (problem !== null) throw new GoJsonError(`invalid number: ${problem}`);
    } else if (Array.isArray(v) || v instanceof RegoObject) {
      const items = Array.isArray(v) ? v : v.entries().map((e) => e[1]);
      for (let i = items.length - 1; i >= 0; i -= 1) todo.push(items[i]);
    }
  }
}
