// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's two parsers (v1/topdown/parse_units.go and parse_bytes.go, sharing
// extractNumAndUnit), with their exact edges:
//
// - Both take a string operand (anything else is the operand type error), delete every
//   '"' character, and then refuse a string holding a space (only ' ', not a tab) with
//   `<name>: spaces not allowed in resource strings`. The amount is the longest leading
//   run of digits, '.', 'e'/'E', '+' and '-', except that an 'e'/'E' not followed by a
//   digit or a sign starts the unit (so "5E" is 5 exa, "5e+K" has amount "5e+"), and an
//   exponent of more than 6 digits -- leading zeros counted -- is
//   `<name>: exponent too large`, before any unit or amount check. The amount's
//   magnitude is bounded as ast.NumberInRange bounds it: read as a 64-bit-precision
//   big.Float, its MantExp exponent must lie in [-100000, 100000] ("1e30000" and
//   "1e-30000" pass, "1e999999" and a 40001-digit integer do not; a zero amount always
//   passes, and an amount that is not a number at all is left for the checks below).
//   No amount at all ("", "GB", "foo") is `<name>: no amount provided` (parse_bytes:
//   "no byte amount provided"). The unit is checked before the amount is read as a
//   number, so "0.0.0x" is an unrecognized unit, while "0.0.0" is
//   `<name>: could not parse amount to a number` (parse_bytes: "could not parse byte
//   amount to a number"). A valid amount is Go's big.Rat/big.Float decimal grammar:
//   an optional sign, digits with an optional point (".5" and "5." both pass, "."
//   does not), and an optional exponent. Every failure is a builtin error; whether it
//   stops the query or only leaves the call undefined is the evaluator's business.
//
// - units.parse keeps the unit's first letter's case and lower-cases the rest, so 'm'
//   (milli) and 'M' (mega) differ while "KI", "kI" and "Ki" are all kibi. Its units
//   are "", m, k/K, ki/Ki, M, mi/Mi, g/G, gi/Gi, t/T, ti/Ti, p/P, pi/Pi, e/E and
//   ei/Ei: decimal steps of 1000, binary steps of 1024, and no "b" or "kb". An unknown
//   one is `units.parse: unit <unit> not recognized`, with the unit as normalized.
//   The product is exact rational arithmetic (big.Rat), except that milli is the
//   float64 nearest 0.001 taken exactly, 1152921504606847/1152921504606846976. An
//   integer result is written plainly ("1G" is 1000000000, "-0K" is 0); any other
//   result is big.Rat's FloatString(10): exactly ten digits after the point, the last
//   rounded half away from zero ("500m" is 0.5000000000, "1.1Ki" is 1126.4000000000,
//   a tiny negative amount is -0.0000000000).
//
// - units.parse_bytes lower-cases the whole string first (Go's strings.ToLower, so the
//   Kelvin sign becomes 'k'), and its units are "", k/kb, ki/kib, m/mb, mi/mib, g/gb,
//   gi/gib, t/tb, ti/tib, p/pb, pi/pib, e/eb and ei/eib. An unknown one is
//   `units.parse_bytes: byte unit <unit> not recognized`. The amount is read as a
//   big.Float of 64 bits of precision (units/float.js, Go's SetString path included),
//   multiplied by the unit at the same precision (rounded again), and truncated
//   toward zero to an integer ("1.1KiB" is 1126, "-2.5" is -2, "-0.5" is 0).

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { numberInRange, parseDecimal, round64 } from './units/float.js';

const decimalStep = (n) => 1000n ** BigInt(n);
const binaryStep = (n) => 1024n ** BigInt(n);

// units.parse factors by normalized unit; milli is handled apart, as a fraction.
const PARSE_FACTORS = new Map([
  ['', 1n],
  ['k', decimalStep(1)], ['K', decimalStep(1)], ['ki', binaryStep(1)], ['Ki', binaryStep(1)],
  ['M', decimalStep(2)], ['mi', binaryStep(2)], ['Mi', binaryStep(2)],
  ['g', decimalStep(3)], ['G', decimalStep(3)], ['gi', binaryStep(3)], ['Gi', binaryStep(3)],
  ['t', decimalStep(4)], ['T', decimalStep(4)], ['ti', binaryStep(4)], ['Ti', binaryStep(4)],
  ['p', decimalStep(5)], ['P', decimalStep(5)], ['pi', binaryStep(5)], ['Pi', binaryStep(5)],
  ['e', decimalStep(6)], ['E', decimalStep(6)], ['ei', binaryStep(6)], ['Ei', binaryStep(6)],
]);

// units.parse_bytes factors by lower-cased unit.
const BYTE_FACTORS = new Map([
  ['', 1n],
  ['k', decimalStep(1)], ['kb', decimalStep(1)], ['ki', binaryStep(1)], ['kib', binaryStep(1)],
  ['m', decimalStep(2)], ['mb', decimalStep(2)], ['mi', binaryStep(2)], ['mib', binaryStep(2)],
  ['g', decimalStep(3)], ['gb', decimalStep(3)], ['gi', binaryStep(3)], ['gib', binaryStep(3)],
  ['t', decimalStep(4)], ['tb', decimalStep(4)], ['ti', binaryStep(4)], ['tib', binaryStep(4)],
  ['p', decimalStep(5)], ['pb', decimalStep(5)], ['pi', binaryStep(5)], ['pib', binaryStep(5)],
  ['e', decimalStep(6)], ['eb', decimalStep(6)], ['ei', binaryStep(6)], ['eib', binaryStep(6)],
]);

// The float64 nearest 0.001, exactly, as big.Rat's SetFloat64 holds it.
const MILLI = [1152921504606847n, 1152921504606846976n];

// Go's strings.ToLower: a simple per-rune mapping, so a final sigma still becomes
// 'σ' and 'İ', which has no simple lower-case, is left alone.
const goLower = (s) => [...s]
  .map((ch) => (ch === 'Σ' ? 'σ' : ch === 'İ' ? ch : ch.toLowerCase()))
  .join('');

// units.parse's unit normalization: the first letter keeps its case, the rest is
// lower-cased. Go slices the first byte, so a unit starting with a multi-byte rune
// is mangled into replacement characters in the error message; that is reproduced.
function normalizeParseUnit(unit) {
  if (unit === '') return unit;
  const first = String.fromCodePoint(unit.codePointAt(0));
  if (first.length === 1 && first.charCodeAt(0) < 128) {
    return unit.length === 1 ? unit : first + goLower(unit.slice(1));
  }
  const code = first.codePointAt(0);
  const bytes = code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  return '�'.repeat(bytes) + goLower(unit.slice(first.length));
}

const isDigit = (ch) => ch >= '0' && ch <= '9';

// extractNumAndUnit: the amount text and the unit text of `s`, with the exponent
// checks (more than 6 exponent digits, then the magnitude bound) as builtin errors.
function extract(name, s) {
  let first = -1;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (!isDigit(ch) && ch !== '.' && ch !== 'e' && ch !== 'E' && ch !== '+' && ch !== '-') {
      first = i;
      break;
    }
    if (ch === 'e' || ch === 'E') {
      const next = s[i + 1];
      if (next === undefined || (!isDigit(next) && next !== '+' && next !== '-')) {
        first = i;
        break;
      }
      if (next === '+' || next === '-') i += 1;
      let end = i + 1;
      while (end < s.length && isDigit(s[end])) end += 1;
      if (end - (i + 1) > 6) throw builtinError(name, 'exponent too large');
    }
  }
  if (first === 0) return { amount: '', unit: s };
  const amount = first > 0 ? s.slice(0, first) : s;
  const unit = first > 0 ? s.slice(first) : '';
  if (!numberInRange(amount)) throw builtinError(name, 'exponent too large');
  return { amount, unit };
}

// The shared front of both builtins: the operand, quote deletion, the space check,
// the split, the no-amount check, the unit (as a [numerator, denominator] factor)
// and only then the amount read as a decimal.
function prepare(name, raw, bytes) {
  operandOf(name, 1, raw, 'string');
  let s = raw.replaceAll('"', '');
  if (bytes) s = goLower(s);
  if (s.includes(' ')) throw builtinError(name, 'spaces not allowed in resource strings');
  const { amount, unit: rawUnit } = extract(name, s);
  if (amount === '') {
    throw builtinError(name, bytes ? 'no byte amount provided' : 'no amount provided');
  }
  const unit = bytes ? rawUnit : normalizeParseUnit(rawUnit);
  let factor;
  if (bytes) {
    const whole = BYTE_FACTORS.get(unit);
    factor = whole === undefined ? undefined : [whole, 1n];
  } else if (unit === 'm') {
    factor = MILLI;
  } else {
    const whole = PARSE_FACTORS.get(unit);
    factor = whole === undefined ? undefined : [whole, 1n];
  }
  if (factor === undefined) {
    throw builtinError(name, bytes ? `byte unit ${unit} not recognized` : `unit ${unit} not recognized`);
  }
  const decimal = parseDecimal(amount);
  if (decimal === null) {
    throw builtinError(
      name,
      bytes ? 'could not parse byte amount to a number' : 'could not parse amount to a number',
    );
  }
  return { decimal, factor };
}

/** `units.parse(x)`: the exact rational product, plain if an integer, else ten places. */
function unitsParse([raw]) {
  const { decimal, factor } = prepare('units.parse', raw, false);
  if (decimal.digits === '') return num('0');
  let numer = BigInt(decimal.digits) * factor[0];
  let denom = factor[1];
  if (decimal.exp10 >= 0) numer *= 10n ** BigInt(decimal.exp10);
  else denom *= 10n ** BigInt(-decimal.exp10);
  const sign = decimal.sign < 0 ? '-' : '';
  if (numer % denom === 0n) return num(`${sign}${numer / denom}`);
  const scaled = numer * 10000000000n;
  let q = scaled / denom;
  if ((scaled % denom) * 2n >= denom) q += 1n;
  const text = q.toString().padStart(11, '0');
  return num(`${sign}${text.slice(0, -10)}.${text.slice(-10)}`);
}

/** `units.parse_bytes(x)`: the 64-bit product of amount and unit, truncated to an integer. */
function unitsParseBytes([raw]) {
  const { decimal, factor } = prepare('units.parse_bytes', raw, true);
  if (decimal.digits === '') return num('0');
  const { q, e } = round64(decimal);
  const product = q * factor[0];
  const shift = product.toString(2).length - 64;
  let kept = product;
  let exp = e;
  if (shift > 0) {
    kept = product >> BigInt(shift);
    const remainder = product - (kept << BigInt(shift));
    const half = 1n << BigInt(shift - 1);
    if (remainder > half || (remainder === half && (kept & 1n) === 1n)) kept += 1n;
    exp = e + shift;
    if (kept === 1n << 64n) {
      kept >>= 1n;
      exp += 1;
    }
  }
  const totalShift = exp - 63;
  const magnitude = totalShift >= 0 ? kept << BigInt(totalShift) : kept >> BigInt(-totalShift);
  if (magnitude === 0n) return num('0');
  return num(`${decimal.sign < 0 ? '-' : ''}${magnitude}`);
}

defineBuiltin('units.parse', { fn: unitsParse });
defineBuiltin('units.parse_bytes', { fn: unitsParseBytes });
