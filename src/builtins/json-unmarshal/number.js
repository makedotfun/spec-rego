// L067-json-unmarshal: OPA's check on a number json.unmarshal reads (v1/ast/term.go NumberChecked and
// validateNumber). Only an exponent form is checked. A small exponent is let through at once, in
// int64 arithmetic that wraps: strconv.Atoi of the exponent text and i + |exp| <= 25000, i the
// exponent marker's index, so 1e9223372036854775807 passes unchecked. Otherwise the number is read as
// a math/big.Float: a text that read refuses is `invalid number: invalid float`, and a value whose
// binary exponent (value = mantissa * 2^exp, 0.5 <= mantissa < 1) passes 100000 either way, or is an
// infinity, is `invalid number: number too big`. The big.Float read itself refuses an exponent past
// its int32 exponent range (adjusted by the mantissa's bit length and fraction digits) and an
// exponent text past int64; a value too small for that range underflows to zero and passes, and a
// zero mantissa passes at any exponent the text can hold.

const MAX_EXP = 100000n;
const MIN_BINARY_EXP = -2147483648n; // big.Float's minExp
const SCAN_LIMIT = 2147483647n; // big.Float's maxExp, the scan's refusal line
const LOG2_10 = 33219280948873623479n; // log2(10) * 10^19, truncated
const LOG2_10_SCALE = 10n ** 19n;

/** The exponent text as an int64, or null when strconv.Atoi refuses it (past int64 either way). */
function atoi64(text) {
  const neg = text.startsWith('-');
  const digits = text.replace(/^[+-]/, '').replace(/^0+(?=\d)/, '');
  if (digits.length > 19) return null;
  const v = BigInt(digits);
  if (neg) return v <= 9223372036854775808n ? -v : null;
  return v <= 9223372036854775807n ? v : null;
}

/** OPA's smallExponent: the exponent parses and i + |exp|, in wrapping int64, is at most 25000. */
function smallExponent(text, i) {
  const exp = atoi64(text.slice(i + 1));
  if (exp === null) return false;
  const abs = BigInt.asIntN(64, exp < 0n ? -exp : exp);
  return BigInt.asIntN(64, BigInt(i) + abs) <= 25000n;
}

/** floor(log2(digits as an integer)); digits has no leading zero and is not zero. */
function floorLog2Digits(digits) {
  if (digits.length <= 100000) return BigInt(BigInt(digits).toString(2).length - 1);
  const head = Number(digits.slice(0, 15));
  return BigInt(Math.floor(Math.log2(head) + (digits.length - 15) * Math.log2(10)));
}

/**
 * The binary exponent of the nonzero value digits * 10^t (digits without leading or trailing zero):
 * floor(log2(value)) + 1, the exponent big.Float's MantExp reports. The 10^t part is exact fixed
 * point; the digits part reads its first 15 digits as a double, so a value within a hair of a power
 * of two may land one exponent off.
 */
function binaryExponent(digits, t) {
  const head = digits.slice(0, 15);
  const mantissa = Number(head) / 10 ** head.length; // 0.digits, in [0.1, 1)
  const scaled = (BigInt(digits.length) + t) * LOG2_10; // (decimal exponent) * log2(10), fixed point
  const whole = scaled / LOG2_10_SCALE - (scaled % LOG2_10_SCALE < 0n ? 1n : 0n);
  const frac = Number(scaled - whole * LOG2_10_SCALE) / 1e19;
  return whole + BigInt(Math.floor(Math.log2(mantissa) + frac)) + 1n;
}

/**
 * checkNumber(text): null when OPA keeps the number, else the message after `invalid number: `
 * ('invalid float' or 'number too big'). `text` is a JSON number's text.
 */
export function checkNumber(text) {
  const i = text.search(/[eE]/);
  if (i < 0 || smallExponent(text, i)) return null;
  const m = /^-?([0-9]+)(?:\.([0-9]+))?[eE]([+-]?[0-9]+)$/.exec(text);
  const frac = m[2] ?? '';
  const digits = (m[1] + frac).replace(/^0+/, '');
  const exp = atoi64(m[3]);
  if (exp === null) return 'invalid float';
  if (digits === '') return null; // a zero mantissa at any exponent the text holds
  const bits = floorLog2Digits(digits);
  if (exp + bits - BigInt(frac.length) >= SCAN_LIMIT) return 'invalid float';
  if (-exp - bits + BigInt(frac.length) - 3n >= SCAN_LIMIT) return 'invalid float';
  const significant = digits.replace(/0+$/, '');
  const t = exp - BigInt(frac.length) + BigInt(digits.length - significant.length);
  const binary = binaryExponent(significant, t);
  if (binary < MIN_BINARY_EXP) return null; // underflows to zero in the big.Float read
  return binary > MAX_EXP || binary < -MAX_EXP ? 'number too big' : null;
}
