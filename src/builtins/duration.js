// L094-duration: time.parse_duration_ns. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's parseExtendedDuration (topdown/time.go). A string with no d, w or y anywhere is Go's
// time.ParseDuration whole: an optional sign, then components of a decimal number (digits, a point and
// fraction digits, at least one digit of the two) and a unit (ns, us, µs U+00B5, μs U+03BC, ms, s, m, h),
// the bare "0" alone being zero. The count is exact in int64: the integer part and the unit product are
// checked against 2^63, the fraction goes through float64 as Go's does (f * (unit / scale), truncated),
// and a positive total past 2^63-1 overflows while -2^63 itself is kept. The errors are Go's:
// `time: invalid duration "<s>"`, `time: missing unit in duration "<s>"` and
// `time: unknown unit "<u>" in duration "<s>"`, the whole original string quoted.
//
// A string holding d, w or y is first read by OPA's durationparser grammar: an optional sign, then one or
// more segments of [0-9.]+ and a unit (ms, us, µs, ns, or one lower-case letter), nothing else. A segment
// in d, w or y is rewritten to hours -- its digits read as a float64, times 24, 168 or 8760, written as
// Go's strconv.FormatFloat(hours, 'f', -1, 64) -- and the rewritten string goes through ParseDuration;
// its error keeps Go's words with the original string quoted in place of the rewritten one. A string the
// grammar refuses, or whose extended digits are no float ("1.5.2d", ".d"), is the invalid-duration error
// of the original. So "1d" is 24h and "1.5d" 36h, but "1.5.2h" never reaches the grammar (no d, w or y)
// and fails in ParseDuration, and "0d" is 0 while a bare "0" beside a day ("0d0") is refused by the grammar.
//
// A non-string operand is eval_type_error `time.parse_duration_ns: operand 1 must be string but got
// <type>`; a refused duration is eval_builtin_error `time.parse_duration_ns: <Go's message>`.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const NAME = 'time.parse_duration_ns';
const LIMIT = 2n ** 63n;
const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n],
  ['μs', 1000n],
  ['ms', 1000000n],
  ['s', 1000000000n],
  ['m', 60000000000n],
  ['h', 3600000000000n],
]);
const COEFFICIENTS = { d: 24, w: 168, y: 8760 };
const SEGMENT = /([0-9.]+)(ms|us|µs|ns|[a-z])/y;
const FLOAT_DIGITS = /^(?:[0-9]+\.?[0-9]*|\.[0-9]+)$/;

const invalid = (orig) => `time: invalid duration ${quote(orig)}`;
const isDigit = (c) => c >= '0' && c <= '9';

/** Go's leadingInt: the digits at the head of `s` as a uint64, or null past 2^63. */
function leadingInt(s) {
  let x = 0n;
  let i = 0;
  for (; i < s.length && isDigit(s[i]); i += 1) {
    if (x > LIMIT / 10n) return null;
    x = x * 10n + BigInt(s[i]);
    if (x > LIMIT) return null;
  }
  return { x, rest: s.slice(i), consumed: i > 0 };
}

/** Go's leadingFraction: fraction digits, stopping accumulation (not consumption) once past 2^63. */
function leadingFraction(s) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  let i = 0;
  for (; i < s.length && isDigit(s[i]); i += 1) {
    if (overflow) continue;
    if (x > (LIMIT - 1n) / 10n) {
      overflow = true;
      continue;
    }
    const y = x * 10n + BigInt(s[i]);
    if (y > LIMIT) {
      overflow = true;
      continue;
    }
    x = y;
    scale *= 10;
  }
  return { x, scale, rest: s.slice(i), consumed: i > 0 };
}

/** Go's time.ParseDuration: the nanosecond count as a BigInt, or the error message string. */
function parseGoDuration(orig) {
  let s = orig;
  let neg = false;
  if (s !== '' && (s[0] === '-' || s[0] === '+')) {
    neg = s[0] === '-';
    s = s.slice(1);
  }
  if (s === '0') return 0n;
  if (s === '') return invalid(orig);
  let d = 0n;
  while (s !== '') {
    if (!(s[0] === '.' || isDigit(s[0]))) return invalid(orig);
    const whole = leadingInt(s);
    if (whole === null) return invalid(orig);
    s = whole.rest;
    let f = 0n;
    let scale = 1;
    let post = false;
    if (s !== '' && s[0] === '.') {
      const fraction = leadingFraction(s.slice(1));
      f = fraction.x;
      scale = fraction.scale;
      post = fraction.consumed;
      s = fraction.rest;
    }
    if (!whole.consumed && !post) return invalid(orig);
    let i = 0;
    while (i < s.length && s[i] !== '.' && !isDigit(s[i])) i += 1;
    if (i === 0) return `time: missing unit in duration ${quote(orig)}`;
    const unitText = s.slice(0, i);
    s = s.slice(i);
    const unit = UNITS.get(unitText);
    if (unit === undefined) return `time: unknown unit ${quote(unitText)} in duration ${quote(orig)}`;
    let v = whole.x;
    if (v > LIMIT / unit) return invalid(orig);
    v *= unit;
    if (f > 0n) {
      v += BigInt(Math.trunc(Number(f) * (Number(unit) / scale)));
      if (v > LIMIT) return invalid(orig);
    }
    d += v;
    if (d > LIMIT) return invalid(orig);
  }
  if (neg) return -d;
  if (d > LIMIT - 1n) return invalid(orig);
  return d;
}

/** Go's strconv.FormatFloat(hours, 'f', -1, 64): the shortest decimal, never in exponent form. */
function formatHours(hours) {
  if (!Number.isFinite(hours)) return hours > 0 ? '+Inf' : '-Inf';
  const text = String(hours);
  const e = text.indexOf('e');
  if (e === -1) return text;
  const mantissa = text.slice(0, e).replace('-', '').replace('.', '');
  const exponent = Number(text.slice(e + 1));
  const sign = text.startsWith('-') ? '-' : '';
  if (exponent >= 0) return sign + mantissa + '0'.repeat(exponent - (mantissa.length - 1));
  return `${sign}0.${'0'.repeat(-exponent - 1)}${mantissa}`;
}

/** OPA's rewrite of a d/w/y string to hours, or null when its grammar or float reading refuses it. */
function rewriteExtended(s) {
  let rest = s;
  let out = '';
  if (rest !== '' && (rest[0] === '-' || rest[0] === '+')) {
    out = rest[0];
    rest = rest.slice(1);
  }
  if (rest === '') return null;
  while (rest !== '') {
    SEGMENT.lastIndex = 0;
    const m = SEGMENT.exec(rest);
    if (m === null) return null;
    const [whole, digits, unit] = m;
    rest = rest.slice(whole.length);
    const coefficient = COEFFICIENTS[unit];
    if (coefficient === undefined) {
      out += whole;
    } else {
      if (!FLOAT_DIGITS.test(digits)) return null;
      out += `${formatHours(Number(digits) * coefficient)}h`;
    }
  }
  return out;
}

/** OPA's parseExtendedDuration: the nanosecond count, or the error message string. */
function parseDuration(s) {
  if (s === '') return invalid(s);
  if (!/[dwy]/.test(s)) return parseGoDuration(s);
  const rewritten = rewriteExtended(s);
  if (rewritten === null) return invalid(s);
  const result = parseGoDuration(rewritten);
  if (typeof result !== 'string') return result;
  const cut = result.lastIndexOf(' ');
  return `${cut === -1 ? result : result.slice(0, cut)} ${quote(s)}`;
}

defineBuiltin(NAME, {
  fn: ([x]) => {
    const s = operandOf(NAME, 1, x, 'string');
    const result = parseDuration(s);
    if (typeof result === 'string') throw builtinError(NAME, result);
    return num(result);
  },
});
