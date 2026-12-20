// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's topdown/parse_units.go and topdown/parse_bytes.go. Both split the input into an amount and a unit
// with the same scanner (a digit, a point, an exponent marker with its sign and at most six exponent digits, and
// stray signs all belong to the amount; anything else starts the unit), refuse a space anywhere, and refuse an
// amount outside ast.NumberInRange's binary-exponent bound before any expansion. They differ after that:
//
// - units.parse keeps the unit's first letter's case (so `m` is milli and `M` is mega), lowercases the rest, and
//   multiplies the amount as an exact rational. The milli factor is the exact value of Go's float64 0.001. An
//   integer answer prints as an integer; any other answer is big.Rat.FloatString(10), ten digits after the point.
// - units.parse_bytes lowercases the whole string first, reads the amount as a 64-bit-precision big.Float,
//   multiplies by the byte factor at that precision, and truncates to an integer.
//
// Both remove every double-quote character before scanning, as OPA does. A wrong operand type is eval_type_error;
// every other failure is eval_builtin_error with OPA's message.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const DECIMAL = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;
const MAX_BINARY_EXP = 100000;

// The decimal amount `text` as {sign, digits, exp10} (value = sign x digits x 10^exp10), or null when Go's
// big.Rat/big.Float would not read it as a decimal number.
function decimalOf(text) {
  const m = DECIMAL.exec(text);
  if (m === null) return null;
  const frac = m[3] ?? m[4] ?? '';
  const digits = ((m[2] ?? '') + frac).replace(/^0+/, '');
  return { sign: m[1] === '-' ? -1 : 1, digits, exp10: Number(m[5] ?? '0') - frac.length };
}

// Sign of (digits x 10^exp10) - 2^power, digits a positive integer's text. Only called near the bound, where the
// powers of five stay modest.
function compareToPow2(digits, exp10, power) {
  const d = BigInt(digits);
  const left = d * 5n ** BigInt(Math.max(exp10, 0)) * 2n ** BigInt(Math.max(exp10 - power, 0));
  const right = 5n ** BigInt(Math.max(-exp10, 0)) * 2n ** BigInt(Math.max(power - exp10, 0));
  return left === right ? 0 : left < right ? -1 : 1;
}

// ast.NumberInRange: an invalid number is in range; a valid one is out when its big.Float binary exponent
// (MantExp: value = mantissa x 2^exp, 0.5 <= mantissa < 1) passes 100000 in either direction.
function numberInRange(text) {
  const dec = decimalOf(text);
  if (dec === null || dec.digits === '') return true;
  const adjusted = dec.exp10 + dec.digits.length; // value lies in [10^(adjusted-1), 10^adjusted)
  if (adjusted > 30104) return false;
  if (adjusted < -30103) return false;
  if (compareToPow2(dec.digits, dec.exp10, MAX_BINARY_EXP) >= 0) return false;
  return compareToPow2(dec.digits, dec.exp10, -MAX_BINARY_EXP - 1) >= 0;
}

const isDigit = (ch) => ch >= '0' && ch <= '9';

// The exponent marker at s[i]: -1 when it starts the unit instead, -2 when more than six exponent digits follow
// (OPA's exponent-too-large), else the index scanning resumes from (the sign's, or the marker's own).
function scanExponent(s, i) {
  const next = s[i + 1];
  if (next === undefined || (!isDigit(next) && next !== '+' && next !== '-')) return -1;
  const at = next === '+' || next === '-' ? i + 1 : i;
  let end = at + 1;
  while (end < s.length && isDigit(s[end])) end++;
  return end - (at + 1) > 6 ? -2 : at;
}

// OPA's extractNumAndUnit. Returns {num, unit}, or null for its exponent-too-large error.
function extractNumAndUnit(s) {
  let boundary = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (!isDigit(ch) && ch !== '.' && ch !== 'e' && ch !== 'E' && ch !== '+' && ch !== '-') {
      boundary = i;
      break;
    }
    if (ch === 'e' || ch === 'E') {
      const at = scanExponent(s, i);
      if (at === -2) return null;
      if (at === -1) {
        boundary = i;
        break;
      }
      i = at;
    }
  }
  if (boundary === 0) return { num: '', unit: s };
  const numText = boundary > 0 ? s.slice(0, boundary) : s;
  const unit = boundary > 0 ? s.slice(boundary) : '';
  return numberInRange(numText) ? { num: numText, unit } : null;
}

// [numerator, denominator] of each units.parse factor. Milli is float64 0.001 exactly, as big.Rat.SetFloat64
// reads it; every other factor is an integer.
const MILLI = [1152921504606847n, 1152921504606846976n];
const PARSE_FACTORS = {
  m: MILLI, '': [1n, 1n], k: [1000n, 1n], K: [1000n, 1n], ki: [1024n, 1n], Ki: [1024n, 1n],
  M: [1000000n, 1n], mi: [1048576n, 1n], Mi: [1048576n, 1n], g: [1000000000n, 1n], G: [1000000000n, 1n],
  gi: [1073741824n, 1n], Gi: [1073741824n, 1n], t: [1000000000000n, 1n], T: [1000000000000n, 1n],
  ti: [1099511627776n, 1n], Ti: [1099511627776n, 1n], p: [1000000000000000n, 1n], P: [1000000000000000n, 1n],
  pi: [1125899906842624n, 1n], Pi: [1125899906842624n, 1n], e: [1000000000000000000n, 1n],
  E: [1000000000000000000n, 1n], ei: [1152921504606846976n, 1n], Ei: [1152921504606846976n, 1n],
};

const BYTE_FACTORS = {
  '': 1n, kb: 1000n, k: 1000n, kib: 1024n, ki: 1024n, mb: 1000000n, m: 1000000n, mib: 1048576n, mi: 1048576n,
  gb: 1000000000n, g: 1000000000n, gib: 1073741824n, gi: 1073741824n, tb: 1000000000000n, t: 1000000000000n,
  tib: 1099511627776n, ti: 1099511627776n, pb: 1000000000000000n, p: 1000000000000000n,
  pib: 1125899906842624n, pi: 1125899906842624n, eb: 1000000000000000000n, e: 1000000000000000000n,
  eib: 1152921504606846976n, ei: 1152921504606846976n,
};

// big.Rat.FloatString(10) of numerator/denominator (denominator positive): ten digits after the point, the last
// rounded half away from zero.
function floatString10(numerator, denominator) {
  const neg = numerator < 0n;
  const scaled = (neg ? -numerator : numerator) * 10n ** 10n;
  let q = scaled / denominator;
  if ((scaled % denominator) * 2n >= denominator) q += 1n;
  const text = q.toString().padStart(11, '0');
  return `${neg ? '-' : ''}${text.slice(0, -10)}.${text.slice(-10)}`;
}

function parseUnits([x]) {
  const name = 'units.parse';
  const s = operandOf(name, 1, x, 'string').replaceAll('"', '');
  if (s.includes(' ')) throw builtinError(name, 'spaces not allowed in resource strings');
  const split = extractNumAndUnit(s);
  if (split === null) throw builtinError(name, 'exponent too large');
  if (split.num === '') throw builtinError(name, 'no amount provided');
  const unit = split.unit.length > 1 ? split.unit[0] + split.unit.slice(1).toLowerCase() : split.unit;
  const factor = PARSE_FACTORS[unit];
  if (factor === undefined) throw builtinError(name, `unit ${unit} not recognized`);
  const dec = decimalOf(split.num);
  if (dec === null) throw builtinError(name, 'could not parse amount to a number');
  if (dec.digits === '') return num(0n);
  const numerator = BigInt(dec.sign) * BigInt(dec.digits) * factor[0] * 10n ** BigInt(Math.max(dec.exp10, 0));
  const denominator = factor[1] * 10n ** BigInt(Math.max(-dec.exp10, 0));
  if (numerator % denominator === 0n) return num(numerator / denominator);
  return num(floatString10(numerator, denominator));
}

const bitLen = (x) => (x === 0n ? 0 : x.toString(2).length);

// round((n / d) x 2^shift) to an integer, to nearest even. n and d are positive.
function roundQuotient(n, d, shift) {
  const numShifted = shift > 0 ? n << BigInt(shift) : n;
  const denShifted = shift < 0 ? d << BigInt(-shift) : d;
  let q = numShifted / denShifted;
  const twice = (numShifted % denShifted) * 2n;
  if (twice > denShifted || (twice === denShifted && q % 2n === 1n)) q += 1n;
  return q;
}

// The decimal dec read as a 64-bit-precision big.Float, as {mantissa, exp} with value = mantissa x 2^exp and a
// 64-bit mantissa (zero keeps mantissa 0). Go rounds to nearest even.
function float64Of(dec) {
  if (dec.digits === '') return { mantissa: 0n, exp: 0 };
  const digits = BigInt(dec.digits);
  const n = dec.exp10 >= 0 ? digits * 5n ** BigInt(dec.exp10) : digits;
  const d = dec.exp10 >= 0 ? 1n : 5n ** BigInt(-dec.exp10);
  let floorLog2 = bitLen(n) - bitLen(d) + dec.exp10;
  const below = dec.exp10 - floorLog2 >= 0
    ? n << BigInt(dec.exp10 - floorLog2) < d
    : n < d << BigInt(floorLog2 - dec.exp10);
  if (below) floorLog2--;
  let mantissa = roundQuotient(n, d, 63 - floorLog2 + dec.exp10);
  if (bitLen(mantissa) > 64) {
    mantissa >>= 1n;
    floorLog2++;
  }
  return { mantissa, exp: floorLog2 - 63 };
}

// mantissa x 2^exp rounded to a 64-bit mantissa, to nearest even, then truncated to an integer.
function truncateFloat64(mantissa, exp) {
  let m = mantissa;
  let e = exp;
  const excess = bitLen(m) - 64;
  if (excess > 0) {
    m = roundQuotient(m, 1n, -excess);
    e += excess;
    if (bitLen(m) > 64) {
      m >>= 1n;
      e++;
    }
  }
  return e >= 0 ? m << BigInt(e) : m >> BigInt(-e);
}

function parseBytes([x]) {
  const name = 'units.parse_bytes';
  const s = operandOf(name, 1, x, 'string').toLowerCase().replaceAll('"', '');
  if (s.includes(' ')) throw builtinError(name, 'spaces not allowed in resource strings');
  const split = extractNumAndUnit(s);
  if (split === null) throw builtinError(name, 'exponent too large');
  if (split.num === '') throw builtinError(name, 'no byte amount provided');
  const factor = BYTE_FACTORS[split.unit];
  if (factor === undefined) throw builtinError(name, `byte unit ${split.unit} not recognized`);
  const dec = decimalOf(split.num);
  if (dec === null) throw builtinError(name, 'could not parse byte amount to a number');
  const f = float64Of(dec);
  return num(BigInt(dec.sign) * truncateFloat64(f.mantissa * factor, f.exp));
}

defineBuiltin('units.parse', { fn: parseUnits });
defineBuiltin('units.parse_bytes', { fn: parseBytes });
