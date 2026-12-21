// L080-units: the number and unit split OPA's units.parse and units.parse_bytes share (topdown/parse_bytes.go,
// extractNumAndUnit): the leading number may carry a sign, a decimal point and an exponent of at most six digits;
// everything from the first character that cannot belong to one is the unit. Both refuse a number outside the
// magnitude bound (ast.NumberInRange).

import { bitLen, parseFloat } from '../arith/bigfloat.js';

const isDigit = (c) => c >= '0' && c <= '9';
const MAX_EXPONENT_DIGITS = 6;

/** Whether the text is an optionally signed decimal with an optional exponent: parts for decimalParts(). */
const DECIMAL = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/;

/** {neg, digits, exp10} of a decimal text, its significant digits and power of ten, or null when it is none. */
export function decimalParts(text) {
  const m = DECIMAL.exec(text);
  if (m === null) return null;
  const frac = m[3] ?? m[4] ?? '';
  const all = (m[2] ?? '') + frac;
  const stripped = all.replace(/^0+/, '');
  const digits = stripped.replace(/0+$/, '');
  const trailing = stripped.length - digits.length;
  return { neg: m[1] === '-', digits, exp10: Number(m[5] ?? '0') - frac.length + trailing };
}

/** The text as a JSON number text big.Float.SetString reads the same, or null when it is not a decimal. */
function canonical(text) {
  const m = DECIMAL.exec(text);
  if (m === null) return null;
  const int = m[2] ?? '0';
  const frac = m[3] ?? m[4] ?? '0';
  const exp = m[5] ?? '0';
  return `${m[1] === '-' ? '-' : ''}${int}.${frac.length === 0 ? '0' : frac}e${exp}`;
}

/** big.Float.SetString(text) at precision 64, or null when the text is no number for it. */
export function bigFloatOf(text) {
  const canon = canonical(text);
  return canon === null ? null : parseFloat(canon, 64);
}

/** ast.NumberInRange: false only for a number whose binary exponent is past 1e5, as validateNumber decides. */
export function numberInRange(text) {
  const parts = decimalParts(text);
  if (parts === null) return true;
  if (parts.digits === '') return true;
  const p = parts.exp10 + parts.digits.length;
  if (p > 30104 || p < -30110) return false;
  const f = bigFloatOf(text);
  if (f === null || f.m === 0n) return true;
  const exp = bitLen(f.m) + f.e;
  return !(exp > 100000 || exp < -100000);
}

/** The exponent digits of `s` past `e` at `at`: true when more than six, as parseInt's check refuses. */
function exponentTooLong(s, at) {
  let end = at;
  while (end < s.length && isDigit(s[end])) end += 1;
  return end - at > MAX_EXPONENT_DIGITS;
}

/**
 * extractNumAndUnit(s): {num, unit}, or {tooLarge: true} when the exponent has more than six digits or the number
 * is out of range. The loop is OPA's, over each character: `e`/`E` only belongs to the number before a digit or
 * sign, and a sign there is skipped for the count of the exponent's digits.
 */
export function extractNumAndUnit(s) {
  let boundary = -1;
  for (let idx = 0; idx < s.length; idx += 1) {
    const r = s[idx];
    if (r === 'e' || r === 'E') {
      const next = s[idx + 1] ?? '';
      if (idx === s.length - 1 || !(isDigit(next) || next === '+' || next === '-')) {
        boundary = idx;
        break;
      }
      if (next === '+' || next === '-') idx += 1;
      if (exponentTooLong(s, idx + 1)) return { tooLarge: true };
      continue;
    }
    if (!(isDigit(r) || r === '.' || r === '+' || r === '-')) {
      boundary = idx;
      break;
    }
  }
  if (boundary === 0) return { num: '', unit: s };
  const num = boundary > 0 ? s.slice(0, boundary) : s;
  const unit = boundary > 0 ? s.slice(boundary) : '';
  return numberInRange(num) ? { num, unit } : { tooLarge: true };
}
