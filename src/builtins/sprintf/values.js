// L061-sprintf operands: how a Rego value stands to Go's fmt verbs, as OPA's sprintf presents it. A string is
// itself; a number is an integer of any size when its value is integral, else a big.Float of 64 bits (the
// representation OPA's arithmetic reads a number as); every other value prints, for %v and %s, as its Rego text
// (core/text.js textOf: `true`, `null`, `["there", 5]`, `{"a": 1}`, `set()`), and a number's %v and %s are its
// own text, so 2e308 prints `2e308` and a big integer prints every digit.

import { decimalOf, isInteger, toBigInt } from '../../core/number.js';
import { textOf } from '../../core/text.js';
import { isNumber } from '../../core/value.js';
import { parseFloat } from '../arith/bigfloat.js';

const MAX_INT_DIGITS = 120000n;

// The exact bigint of an integer-valued number, or null when it is not integral or is past any printable size.
function integerOf(n) {
  const direct = toBigInt(n);
  if (direct !== null) return direct;
  if (!isInteger(n)) return null;
  const d = decimalOf(n);
  if (d.sign === 0) return 0n;
  if (d.exp > MAX_INT_DIGITS) return null;
  const zeros = d.exp - BigInt(d.digits.length);
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** zeros;
}

/**
 * An argument classified for formatting: {kind, v} with kind string, bool, null, int (with `big`), float (with
 * `bf`, a 64-bit big.Float) or composite (array, object, set).
 */
export function classify(v) {
  if (typeof v === 'string') return { kind: 'string', v };
  if (v === true || v === false) return { kind: 'bool', v };
  if (v === null) return { kind: 'null', v };
  if (isNumber(v)) {
    // A number written as an integer is an integer; one written with a point or an exponent is a float, even
    // when its value is integral, as the int64/big.Int against big.Float choice in OPA falls out. An
    // integer-valued float still serves the integer verbs through integerValue below.
    if (/^-?[0-9]+$/.test(v.text)) return { kind: 'int', v, big: BigInt(v.text) };
    return { kind: 'float', v, bf: parseFloat(v.text) };
  }
  return { kind: 'composite', v };
}

/** The big.Float of a numeric argument, integer or not, as OPA's NumberToFloat reads it. */
export function floatOf(arg) {
  return arg.kind === 'float' ? arg.bf : parseFloat(arg.v.text);
}

/** What %s prints, and what %v prints but for a string under #: the string itself, else the value's Rego text. */
export function textValue(arg) {
  return arg.kind === 'string' ? arg.v : textOf(arg.v);
}

/** The exact bigint of a numeric argument whose value is integral, else null. */
export function integerValue(arg) {
  if (arg.kind === 'int') return arg.big;
  if (arg.kind === 'float') return integerOf(arg.v);
  return null;
}

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/** Whether an integer argument fits Go's int64 (its type name in a bad-verb report). */
export function fitsInt64(big) {
  return big >= INT64_MIN && big <= INT64_MAX;
}
