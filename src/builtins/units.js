// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves". OPA v1.23.0's own resource-quantity
// parsers (topdown/parse_units.go, topdown/parse_bytes.go; no k8s/docker library underneath), exact edges: - Both
// remove every '"' and refuse an ASCII space anywhere (`spaces not allowed in resource strings`). parse_bytes lower-
// cases the whole string; parse lower-cases only the unit after its first letter, so `m` (milli) and `M` (mega) stay
// distinct while `KI`, `Ki`, `ki` are one unit. The amount is the leading run of digits (Unicode decimal digits
// included), '.', '+' and '-', with an 'e'/'E' joining the run whenever the next character is a digit or a sign (so
// `1e+K` has amount `1e+`, and `1e3.5K` amount `1e3.5`, both then unparseable) -- a trailing 'e'/'E' with nothing
// numeric after it is the exa unit. The exponent's raw digit count, leading zeros included and sign excluded, is at
// most six (OPA's maxExponentDigits): `1e0000001K` and even `0e1234567K` are `exponent too large`, judged while
// splitting, before the unit and the amount are looked at. No amount is `no amount provided` / `no byte amount
// provided`; an unlisted unit is `unit <unit> not recognized` / `byte unit <unit> not recognized`, checked before the
// amount, which must be a plain decimal float or it is `could not parse (byte) amount to a number`. - units.parse
// multiplies the exact decimal amount by the unit in exact rational arithmetic (OPA's big.Rat, issue 4856), except
// milli, whose multiplier is the float64 nearest 0.001 taken exactly (big.Rat.SetFloat64): 1000m is 1.0000000000, not
// 1. An integer result prints as an integer; any other result prints with exactly ten decimal places, rounded half
// away from zero, trailing zeros kept (big.Rat.FloatString(10)): 1.1Ki is 1126.4000000000, a tiny negative keeps its
// sign as -0.0000000000. - units.parse_bytes accepts the same units with an optional trailing b/B (a bare `b` is not a
// unit) and computes in a 64-bit big.Float: amount rounded to 64 significant bits, times the unit, rounded to 64 bits
// again, truncated toward zero. Observable: 0.001mb is 999, not 1000; 1.1KiB is 1126 by truncation, not rounding to
// nearest. - A result whose magnitude, rounded to 64 bits, has a binary exponent beyond +-100000 (the bound OPA's
// other number paths use) is `exponent too large`, judged on the result, unit included: a long mantissa of the same
// magnitude fails alike, 1.000...0 passes, zero always passes. Whether an error stops the query or only leaves the
// call undefined is the evaluator's business, as everywhere: a builtin always throws.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// Decimal units step by 1000, binary by 1024, kilo/kibi to exa/exbi. parse's milli is the float64 0.001 exactly:
// 1152921504606847 * 2^-60.
const DECIMAL = [1000n, 1000000n, 1000000000n, 1000000000000n, 1000000000000000n, 1000000000000000000n];
const BINARY = [1024n, 1048576n, 1073741824n, 1099511627776n, 1125899906842624n, 1152921504606846976n];
const LETTERS = ['k', 'm', 'g', 't', 'p', 'e'];

function unitTable(bytes) {
  const table = new Map([['', { factor: 1n, denPow2: 0, log10: 0 }]]);
  if (!bytes) table.set('m', { factor: 1152921504606847n, denPow2: 60, log10: -3 });
  LETTERS.forEach((letter, i) => {
    const decimal = { factor: DECIMAL[i], denPow2: 0, log10: 3 * (i + 1) };
    const binary = { factor: BINARY[i], denPow2: 0, log10: 3.01 * (i + 1) };
    if (bytes) {
      table.set(letter, decimal); table.set(`${letter}b`, decimal);
      table.set(`${letter}i`, binary); table.set(`${letter}ib`, binary);
    } else {
      // First letter kept as written (m/M apart), the rest already lowered.
      for (const first of [letter, letter.toUpperCase()]) {
        if (!(first === 'm' && i === 1)) table.set(first, decimal);
        table.set(`${first}i`, binary);
      }
    }
  });
  return table;
}
const PARSE_UNITS = unitTable(false);
const BYTES_UNITS = unitTable(true);

// Go's strings.ToLower maps each rune alone: no 1-to-many expansion (U+0130 stays itself), no context-sensitive final
// sigma.
function lowerGo(s) {
  if (/^[\x00-\x7F]*$/.test(s)) return s.toLowerCase();
  let out = '';
  for (const ch of s) {
    const lowered = ch.toLowerCase();
    out += [...lowered].length === 1 ? lowered : ch;
  }
  return out;
}

const ND = /\p{Nd}/u;
const isDigit = (ch) => ch !== undefined
  && ((ch >= '0' && ch <= '9') || (ch.codePointAt(0) > 127 && ND.test(ch)));

/** The character at index `i` of `s` as a whole code point, or undefined past the end. */
function charAt(s, i) {
  return i < s.length ? String.fromCodePoint(s.codePointAt(i)) : undefined;
}

/**
 * The amount/unit split of `s`, OPA's single rune scan: digits, '.', '+'
 * and '-' are numeric wherever they fall, and an 'e'/'E' after at least
 * one character is numeric when the next character is a digit or a sign,
 * the scan then carrying on past it. The first such exponent's raw digit
 * count (leading zeros in, sign out) over six fails at once, before the
 * unit or the amount is judged -- zero gets no exemption.
 */
function splitAmountUnit(s, fail) {
  let i = 0;
  let exponentSeen = false;
  while (i < s.length) {
    const ch = charAt(s, i);
    if (isDigit(ch) || ch === '.' || ch === '+' || ch === '-') { i += ch.length; continue; }
    if ((ch === 'e' || ch === 'E') && i > 0) {
      const next = charAt(s, i + 1);
      if (isDigit(next) || next === '+' || next === '-') {
        if (!exponentSeen) {
          exponentSeen = true;
          let j = i + 1;
          if (s[j] === '+' || s[j] === '-') j += 1;
          let digits = 0;
          while (isDigit(charAt(s, j))) { digits += 1; j += charAt(s, j).length; }
          if (digits > 6) fail('exponent too large');
        }
        i += 1;
        continue;
      }
    }
    break;
  }
  return [s.slice(0, i), s.slice(i)];
}

const AMOUNT = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;

/**
 * The operand split and validated in OPA's error order: spaces, exponent
 * digit count (while splitting), no amount, unrecognized unit,
 * unparseable amount, magnitude. Returns {sign, digits, exp10, unit}
 * (value sign * digits * 10^exp10 * unit, digits significant), or
 * {zero: true, unit} for zero within the exponent digit limit.
 */
function parseOperand(name, raw, bytes) {
  let s = operandOf(name, 1, raw, 'string').replaceAll('"', '');
  if (bytes) s = lowerGo(s);
  const fail = (message) => { throw builtinError(name, message); };
  if (s.includes(' ')) fail('spaces not allowed in resource strings');
  const [amount, rawUnit] = splitAmountUnit(s, fail);
  if (amount === '') fail(bytes ? 'no byte amount provided' : 'no amount provided');
  const unitText = bytes || rawUnit.length <= 1 ? rawUnit : rawUnit[0] + lowerGo(rawUnit.slice(1));
  const unit = (bytes ? BYTES_UNITS : PARSE_UNITS).get(unitText);
  if (unit === undefined) fail(bytes ? `byte unit ${unitText} not recognized` : `unit ${unitText} not recognized`);
  const m = AMOUNT.exec(amount);
  if (m === null) fail(bytes ? 'could not parse byte amount to a number' : 'could not parse amount to a number');
  const frac = m[3] ?? m[4] ?? '';
  const digits = (m[2] ?? '') + frac;
  let first = 0;
  while (digits[first] === '0') first += 1;
  if (first === digits.length) return { zero: true, unit };
  const exponent = m[5] === undefined ? 0 : Number(m[5]);
  let last = digits.length;
  while (digits[last - 1] === '0') last -= 1;
  const significant = digits.slice(first, last);
  const trailing = digits.length - last;
  const exp10 = exponent - frac.length + trailing;
  // Decimal order near enough to refuse a far-past-bound magnitude before anything is expanded; the exact check is
  // below.
  const order = significant.length + exp10 + unit.log10;
  if (order > 30120 || order < -30120) fail('exponent too large');
  return { sign: m[1] === '-' ? -1 : 1, digits: significant, exp10, unit };
}

const POW10 = new Map();
function pow10(n) {
  let value = POW10.get(n);
  if (value === undefined) { value = 10n ** BigInt(n); POW10.set(n, value); }
  return value;
}

// coeff * 10^exp10 * 2^-denPow2 rounded to a 64-bit significand, nearest even, as Go's big.Float at precision 64:
// {sig, shift}, value sig * 2^shift with sig in [2^63, 2^64).
function round64(coeff, exp10, denPow2) {
  let numerator = coeff;
  let denominator = 1n;
  if (exp10 >= 0) numerator *= pow10(exp10);
  else denominator *= pow10(-exp10);
  const coeffText = coeff.toString();
  let e = Math.floor(Math.log2(Number(`0.${coeffText.slice(0, 15)}`))
    + (coeffText.length + exp10) * Math.log2(10)) - denPow2;
  const compare = (power) => {
    const shift = power + denPow2;
    const left = shift < 0 ? numerator << BigInt(-shift) : numerator;
    const right = shift >= 0 ? denominator << BigInt(shift) : denominator;
    return left === right ? 0 : left < right ? -1 : 1;
  };
  while (compare(e) < 0) e -= 1;
  while (compare(e + 1) >= 0) e += 1;
  const shift = e - 63 + denPow2;
  if (shift >= 0) denominator <<= BigInt(shift);
  else numerator <<= BigInt(-shift);
  let sig = numerator / denominator;
  const twice = (numerator % denominator) * 2n;
  if (twice > denominator || (twice === denominator && (sig & 1n) === 1n)) sig += 1n;
  if (sig === 1n << 64n) { sig >>= 1n; e += 1; }
  return { sig, shift: e - 63 };
}

/**
 * digits * 10^exp10 * factor * 2^-denPow2 rounded to 64 bits, keeping only
 * as many leading digits as needed: a dropped tail is an interval
 * [kept, kept + 1), widened only when it straddles a rounding boundary.
 */
function roundDecimal64(digits, exp10, factor, denPow2) {
  for (const keep of [100, 1000, 10000, 100000, digits.length]) {
    const kept = digits.slice(0, Math.min(keep, digits.length));
    const dropped = digits.length - kept.length;
    const coeff = BigInt(kept) * factor;
    const rounded = round64(coeff, exp10 + dropped, denPow2);
    if (dropped === 0) return rounded;
    const upper = round64(coeff + factor, exp10 + dropped, denPow2);
    if (upper.sig === rounded.sig && upper.shift === rounded.shift) return rounded;
  }
  return round64(BigInt(digits) * factor, exp10, denPow2);
}

// The magnitude bound: the 64-bit rounding of the result must have a binary exponent (MantExp) within +-100000, as
// OPA's other number paths require.
function checkMagnitude(name, parsed) {
  const { digits, exp10, unit } = parsed;
  const { shift } = roundDecimal64(digits, exp10, unit.factor, unit.denPow2);
  if (64 + shift > 100000 || 64 + shift < -100000) throw builtinError(name, 'exponent too large');
}

// A decimal digit string times a positive bigint factor, chunk by chunk, so a mantissa of any length costs linear
// time.
function mulDecimal(digits, factor) {
  if (factor === 1n) return digits;
  const parts = [];
  let carry = 0n;
  for (let end = digits.length; end > 0; end -= 9) {
    const start = Math.max(0, end - 9);
    const cur = BigInt(digits.slice(start, end)) * factor + carry;
    carry = cur / 1000000000n;
    parts.push(String(cur % 1000000000n).padStart(9, '0'));
  }
  while (carry > 0n) { parts.push(String(carry % 1000000000n).padStart(9, '0')); carry /= 1000000000n; }
  return parts.reverse().join('').replace(/^0+(?=[0-9])/, '');
}

function increment(digits) {
  const chars = [...digits];
  for (let i = chars.length - 1; i >= 0; i -= 1) {
    if (chars[i] !== '9') { chars[i] = String(Number(chars[i]) + 1); return chars.join(''); }
    chars[i] = '0';
  }
  return `1${chars.join('')}`;
}

// units.parse: the exact product, an integer plainly or FloatString(10).
function parseUnits([raw]) {
  const parsed = parseOperand('units.parse', raw, false);
  if (parsed.zero) return num('0');
  checkMagnitude('units.parse', parsed);
  const { sign, digits, exp10, unit } = parsed;
  // Milli's 2^-60 is 5^60 * 10^-60, so every unit is a decimal scaling: value = mulDecimal(digits, factor * 5^denPow2)
  // * 10^(exp10 - denPow2). Digits past 30200 significant places can only be a sticky tail: the integer part is at
  // most 30103 digits inside the magnitude bound.
  const kept = digits.slice(0, 30200);
  const sticky = /[1-9]/.test(digits.slice(30200));
  const dropped = digits.length - kept.length;
  let result = mulDecimal(kept, unit.factor * 5n ** BigInt(unit.denPow2));
  let resultExp = exp10 + dropped - unit.denPow2;
  let resultLast = result.length;
  while (result[resultLast - 1] === '0') resultLast -= 1;
  resultExp += result.length - resultLast;
  result = result.slice(0, resultLast);
  const prefix = sign < 0 ? '-' : '';
  if (resultExp >= 0 && !sticky) return num(prefix + result + '0'.repeat(resultExp));
  const point = result.length + resultExp;
  let whole;
  let frac;
  if (point <= 0) { whole = '0'; frac = '0'.repeat(-point) + result; }
  else if (point >= result.length) { whole = result + '0'.repeat(point - result.length); frac = ''; }
  else { whole = result.slice(0, point); frac = result.slice(point); }
  let combined = whole + (frac + '00000000000').slice(0, 10);
  if ((frac[10] ?? '0') >= '5') combined = increment(combined);
  const intPart = combined.slice(0, -10).replace(/^0+(?=[0-9])/, '');
  return num(`${prefix}${intPart}.${combined.slice(-10)}`);
}

// units.parse_bytes: big.Float precision 64 twice, then truncate toward zero.
function parseBytes([raw]) {
  const parsed = parseOperand('units.parse_bytes', raw, true);
  if (parsed.zero) return num('0');
  const { sign, digits, exp10, unit } = parsed;
  const amount = roundDecimal64(digits, exp10, 1n, 0);
  const product = amount.sig * unit.factor;
  const bits = product.toString(2).length;
  let sig;
  let shift;
  if (bits <= 64) {
    sig = product << BigInt(64 - bits);
    shift = amount.shift - (64 - bits);
  } else {
    const drop = bits - 64;
    sig = product >> BigInt(drop);
    const remainder = product - (sig << BigInt(drop));
    const half = 1n << BigInt(drop - 1);
    if (remainder > half || (remainder === half && (sig & 1n) === 1n)) sig += 1n;
    shift = amount.shift + drop;
    if (sig === 1n << 64n) { sig >>= 1n; shift += 1; }
  }
  if (64 + shift > 100000 || 64 + shift < -100000) throw builtinError('units.parse_bytes', 'exponent too large');
  const magnitude = shift >= 0 ? sig << BigInt(shift) : sig >> BigInt(-shift);
  return num(sign < 0 ? -magnitude : magnitude);
}

defineBuiltin('units.parse', { fn: parseUnits });
defineBuiltin('units.parse_bytes', { fn: parseBytes });
