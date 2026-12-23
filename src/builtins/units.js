// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// Follows OPA v1.23.0's v1/topdown/parse_units.go and v1/topdown/parse_bytes.go:
// - Both strip '"' characters from the input string.
// - units.parse_bytes lowercases the whole string; units.parse keeps the first
//   letter's case to distinguish 'm' (milli, 0.001) from 'M' (mega, 1e6).
// - Spaces anywhere in the stripped string raise an error.
// - Scientific notation exponent digits are capped at 6 and validated against
//   OPA's ast.NumberInRange bound (|log2| <= 100000).
// - units.parse computes an exact rational product and formats integers plainly
//   or non-integers to 10 fractional digits (matching Go big.Rat.FloatString(10)).
// - units.parse_bytes multiplies as an exact decimal/binary rational and
//   truncates toward zero (matching Go big.Float.Int).

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const MAX_EXP_DIGITS = 6;
const MAX_NUMBER_EXP = 100000n;
const TWO_POW_100000 = 2n ** MAX_NUMBER_EXP;
const TWO_POW_100066 = 2n ** 100066n;
const ROUND_HALF_65 = 2n ** 65n - 1n;

const SI_K = 1000n;
const SI_M = SI_K * 1000n;
const SI_G = SI_M * 1000n;
const SI_T = SI_G * 1000n;
const SI_P = SI_T * 1000n;
const SI_E = SI_P * 1000n;

const BI_K = 1024n;
const BI_M = BI_K * 1024n;
const BI_G = BI_M * 1024n;
const BI_T = BI_G * 1024n;
const BI_P = BI_T * 1024n;
const BI_E = BI_P * 1024n;

const UNITS_FACTORS = {
  '': [1n, 1n],
  m: [1n, 1000n],
  k: [SI_K, 1n],
  K: [SI_K, 1n],
  ki: [BI_K, 1n],
  Ki: [BI_K, 1n],
  M: [SI_M, 1n],
  mi: [BI_M, 1n],
  Mi: [BI_M, 1n],
  g: [SI_G, 1n],
  G: [SI_G, 1n],
  gi: [BI_G, 1n],
  Gi: [BI_G, 1n],
  t: [SI_T, 1n],
  T: [SI_T, 1n],
  ti: [BI_T, 1n],
  Ti: [BI_T, 1n],
  p: [SI_P, 1n],
  P: [SI_P, 1n],
  pi: [BI_P, 1n],
  Pi: [BI_P, 1n],
  e: [SI_E, 1n],
  E: [SI_E, 1n],
  ei: [BI_E, 1n],
  Ei: [BI_E, 1n],
};

const BYTES_FACTORS = {
  '': 1n,
  k: SI_K,
  kb: SI_K,
  ki: BI_K,
  kib: BI_K,
  m: SI_M,
  mb: SI_M,
  mi: BI_M,
  mib: BI_M,
  g: SI_G,
  gb: SI_G,
  gi: BI_G,
  gib: BI_G,
  t: SI_T,
  tb: SI_T,
  ti: BI_T,
  tib: BI_T,
  p: SI_P,
  pb: SI_P,
  pi: BI_P,
  pib: BI_P,
  e: SI_E,
  eb: SI_E,
  ei: BI_E,
  eib: BI_E,
};

const NUM_RE = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;

const isDigit = (ch) => ch >= '0' && ch <= '9';

function parseDecimalParts(s) {
  const m = NUM_RE.exec(s);
  if (m === null) return null;
  const sign = m[1] === '-' ? -1n : 1n;
  const whole = m[2] ?? '';
  const frac = m[3] ?? m[4] ?? '';
  const exp = m[5] === undefined ? 0n : BigInt(m[5]);
  return { sign, whole, frac, exp };
}

function numberInRange(s) {
  const p = parseDecimalParts(s);
  if (p === null) return true;
  const digits = (p.whole + p.frac).replace(/^0+/, '');
  if (digits === '') return true;
  const order = p.exp - BigInt(p.frac.length) + BigInt(digits.length);
  // 2^100000 ~= 10^30102.999566..., 2^-100001 ~= 10^-30103.300596...
  if (order > 30104n) return false;
  if (order < -30103n) return false;
  if (order < 30102n && order > -30101n) return true;

  const coeff = BigInt(digits);
  const k = p.exp - BigInt(p.frac.length);
  if (order >= 30102n) {
    // Reject if |value| > 2^100000 * (1 + 2^-65) approx (check > 2^100000)
    return k >= 0n
      ? coeff * 10n ** k <= TWO_POW_100000
      : coeff <= TWO_POW_100000 * 10n ** -k;
  }
  // Lower bound: reject if rounded 64-bit value < 2^-100001
  return k >= 0n
    ? coeff * 10n ** k * TWO_POW_100066 >= ROUND_HALF_65
    : coeff * TWO_POW_100066 >= ROUND_HALF_65 * 10n ** -k;
}

function extractNumAndUnit(s) {
  let firstNonNumIdx = -1;
  for (let idx = 0; idx < s.length; idx += 1) {
    const ch = s[idx];
    const isNumChar = isDigit(ch) || ch === '.';
    if (!isNumChar && ch !== 'e' && ch !== 'E' && ch !== '+' && ch !== '-') {
      firstNonNumIdx = idx;
      break;
    }
    if (ch === 'e' || ch === 'E') {
      const next = idx + 1 < s.length ? s[idx + 1] : '';
      if (next === '' || (!isDigit(next) && next !== '+' && next !== '-')) {
        firstNonNumIdx = idx;
        break;
      }
      if (next === '+' || next === '-') idx += 1;
      const expStart = idx + 1;
      let expEnd = expStart;
      while (expEnd < s.length && isDigit(s[expEnd])) expEnd += 1;
      if (expEnd - expStart > MAX_EXP_DIGITS) {
        return { error: true };
      }
    }
  }

  if (firstNonNumIdx === 0) return { numText: '', unit: s, error: false };
  const numText = firstNonNumIdx > 0 ? s.slice(0, firstNonNumIdx) : s;
  const unit = firstNonNumIdx > 0 ? s.slice(firstNonNumIdx) : '';
  if (!numberInRange(numText)) return { error: true };
  return { numText, unit, error: false };
}

function toRational(parsed) {
  const digits = (parsed.whole + parsed.frac).replace(/^0+/, '');
  if (digits === '') return [0n, 1n];
  let numer = parsed.sign * BigInt(digits);
  let denom = 1n;
  const k = parsed.exp - BigInt(parsed.frac.length);
  if (k >= 0n) numer *= 10n ** k;
  else denom *= 10n ** -k;
  return [numer, denom];
}

function formatFloat10(numer, denom) {
  const neg = numer < 0n;
  const absNum = neg ? -numer : numer;
  const scale = 10n ** 10n;
  const scaled = absNum * scale;
  let q = scaled / denom;
  const rem = scaled % denom;
  if (rem * 2n >= denom) q += 1n;
  const s = q.toString().padStart(11, '0');
  const intPart = s.slice(0, s.length - 10);
  const fracPart = s.slice(s.length - 10);
  return `${neg ? '-' : ''}${intPart}.${fracPart}`;
}

function unitsParse([raw]) {
  operandOf('units.parse', 1, raw, 'string');
  const s = raw.replaceAll('"', '');
  if (s.includes(' ')) throw builtinError('units.parse', 'spaces not allowed in resource strings');

  const extracted = extractNumAndUnit(s);
  if (extracted.error) throw builtinError('units.parse', 'exponent too large');
  if (extracted.numText === '') throw builtinError('units.parse', 'no amount provided');

  const rawUnit = extracted.unit;
  const unit = rawUnit.length > 1 ? rawUnit[0] + rawUnit.slice(1).toLowerCase() : rawUnit;
  const factor = UNITS_FACTORS[unit];
  if (factor === undefined) throw builtinError('units.parse', `unit ${unit} not recognized`);

  const parsed = parseDecimalParts(extracted.numText);
  if (parsed === null) throw builtinError('units.parse', 'could not parse amount to a number');

  const [n0, d0] = toRational(parsed);
  const numer = n0 * factor[0];
  const denom = d0 * factor[1];
  if (numer % denom === 0n) return num((numer / denom).toString());
  return num(formatFloat10(numer, denom));
}

function unitsParseBytes([raw]) {
  operandOf('units.parse_bytes', 1, raw, 'string');
  const s = raw.toLowerCase().replaceAll('"', '');
  if (s.includes(' ')) throw builtinError('units.parse_bytes', 'spaces not allowed in resource strings');

  const extracted = extractNumAndUnit(s);
  if (extracted.error) throw builtinError('units.parse_bytes', 'exponent too large');
  if (extracted.numText === '') throw builtinError('units.parse_bytes', 'no byte amount provided');

  const factor = BYTES_FACTORS[extracted.unit];
  if (factor === undefined) throw builtinError('units.parse_bytes', `byte unit ${extracted.unit} not recognized`);

  const parsed = parseDecimalParts(extracted.numText);
  if (parsed === null) throw builtinError('units.parse_bytes', 'could not parse byte amount to a number');

  const [n0, d0] = toRational(parsed);
  const total = (n0 * factor) / d0;
  return num(total.toString());
}

defineBuiltin('units.parse', { fn: unitsParse });
defineBuiltin('units.parse_bytes', { fn: unitsParseBytes });
