// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh over arbitrary-precision integers. Its
// row is in DESIGN.md "Leaves".
//
// OPA's bit builtins (topdown/bits.go) work on big integers, read as its BigIntOperand reads them: an integer
// value in any spelling (`7`, `7.0`, `1e3`) is exact however many digits it has, a non-number operand is refused
// as `bits.and: operand 1 must be number but got string`, and a number that is not an integer as
// `bits.and: operand 1 must be integer number but got floating-point number`. The operations are two's-complement
// over the infinite sign extension, as Go's math/big has them, so bits.negate(x) is -x - 1, bits.and(-1, 255) is
// 255, and a right shift of a negative number keeps its sign (bits.rsh(-8, 2) is -2, bits.rsh(-1, 100) is -1);
// a left shift past 64 bits loses nothing (bits.lsh(9223372036854775807, 1) is 18446744073709551614).
//
// A shift count is read as OPA's IntOperand reads an integer (util.Atoi64: digits, zeros after a decimal point
// allowed, fitting an int64, so `3.0` is a count and `1e1` and a 20-digit integer are not, each refused as a
// floating-point number), and a negative count is then refused in its own words: `bits.lsh: operand 2 must be an
// unsigned integer number but got a negative integer`. Operands are checked in order, so a bad first operand is
// reported before a bad second one. Whether an error stops the query or only leaves the call undefined is the
// evaluator's business (DESIGN.md "Builtin errors").

import { num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

// The big integer operand at `pos`, or the eval_type_error OPA's BigIntOperand raises for it. toBigInt reads
// an integer value in any spelling; a plain integer literal past its digit cap is still read exactly.
function bigIntOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  let n = toBigInt(value);
  if (n === null && /^-?[0-9]+$/.test(value.text)) n = BigInt(value.text);
  if (n === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return n;
}

// The shift count as a non-negative bigint, as OPA's IntOperand reads it (util.Atoi64: at most 19 characters
// after the sign, zeros only after a decimal point, inside an int64) with the unsigned check on top, or the
// eval_type_error either refusal raises.
function shiftOperand(name, value) {
  if (!isNumber(value)) throw operandTypeError(name, 2, value, 'number');
  const stripped = value.text.replace(/\.0+$/, '');
  const readable = /^-?[0-9]+$/.test(stripped) && value.text.replace('-', '').length <= 19;
  const n = readable ? BigInt(stripped) : null;
  if (n === null || n < -(2n ** 63n) || n > 2n ** 63n - 1n) {
    throw operandError(name, 2, 'must be integer number but got floating-point number');
  }
  if (n < 0n) throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
  return n;
}

function binary(name, op, [a, b]) {
  const x = bigIntOperand(name, 1, a);
  const y = bigIntOperand(name, 2, b);
  return num(op(x, y));
}

function shift(name, left, [a, b]) {
  const x = bigIntOperand(name, 1, a);
  const count = shiftOperand(name, b);
  if (left) {
    if (x === 0n) return num(0n);
    // A count near the int64 ceiling asks for a bigint past the engine's maximum size, which JS
    // refuses with a bare RangeError; surface it as a builtin error instead of crashing the query.
    try { return num(x << count); } catch (e) {
      if (e instanceof RangeError) throw builtinError(name, 'shift count too large');
      throw e;
    }
  }
  // A right shift past the operand's own bits is settled by its sign alone, however large the count is.
  if (count > BigInt(x.toString(2).length)) return num(x < 0n ? -1n : 0n);
  return num(x >> count);
}

defineBuiltin('bits.and', { fn: (args) => binary('bits.and', (x, y) => x & y, args) });
defineBuiltin('bits.or', { fn: (args) => binary('bits.or', (x, y) => x | y, args) });
defineBuiltin('bits.xor', { fn: (args) => binary('bits.xor', (x, y) => x ^ y, args) });
defineBuiltin('bits.negate', { fn: ([a]) => num(~bigIntOperand('bits.negate', 1, a)) });
defineBuiltin('bits.lsh', { fn: (args) => shift('bits.lsh', true, args) });
defineBuiltin('bits.rsh', { fn: (args) => shift('bits.rsh', false, args) });
