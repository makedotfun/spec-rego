// L094-duration: time.parse_duration_ns (DESIGN.md "Leaves"). OPA v1.23.0's
// builtinParseDurationNanos (v1/topdown/time.go): Go's time.ParseDuration, extended with the
// units d (24h), w (7*24h) and y (365*24h). A string holding none of d, w or y goes to Go's
// parser as it stands. One holding any of them is first read by OPA's durationparser grammar
// (an optional sign, then segments of [0-9.]+ and a unit: ms, us, µs, ns or one lower-case
// letter); each extended segment is rewritten to hours through a float64 (the digits read by
// strconv.ParseFloat, multiplied by 24, 168 or 8760, written back by strconv.FormatFloat with
// 'f' and the smallest digit count that round-trips), the other segments kept as written, and
// the rewritten string goes to Go's parser. A grammar failure, or digits ParseFloat refuses
// (".", "1.2.3", a value past float64), is `time: invalid duration "<s>"`; a failure of the
// rewritten string keeps Go's message with the original string in place of the rewritten one.
//
// Go's parser: an optional sign, then segments of an integer part, an optional fraction and a
// unit (ns, us, µs, μs, ms, s, m, h); "0", signed or not, is the one unitless value. The total
// is an int64 of nanoseconds: a magnitude past 2^63, or a positive one past 2^63-1, is
// `time: invalid duration "<s>"`, as is a segment with no digits; a number with no unit is
// `time: missing unit in duration "<s>"` and an unlisted unit is
// `time: unknown unit "<u>" in duration "<s>"`. The fraction contributes through a float64,
// as Go computes it, so its last nanoseconds are Go's rounding, not exact decimal arithmetic.
// A non-string operand is the usual operand type error. Whether an error stops the query or
// only leaves the call undefined is the evaluator's strict switch, as everywhere.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const NAME = 'time.parse_duration_ns';
const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n], // U+00B5 micro sign
  ['μs', 1000n], // U+03BC Greek small mu
  ['ms', 1000000n],
  ['s', 1000000000n],
  ['m', 60000000000n],
  ['h', 3600000000000n],
]);
const EXTENDED = new Map([['d', 24], ['w', 168], ['y', 8760]]);
const MAX_MAGNITUDE = 1n << 63n;
const SEGMENT = /^([0-9.]+)(ms|us|µs|ns|[a-z])/;

const invalid = (s) => `time: invalid duration ${quote(s)}`;
const isDigit = (c) => c >= '0' && c <= '9';

// Go's leadingInt: the leading [0-9]* of s as a uint64, or null on its overflow check.
function leadingInt(s) {
  let x = 0n;
  let i = 0;
  while (i < s.length && isDigit(s[i])) {
    if (x > MAX_MAGNITUDE / 10n) return null;
    x = x * 10n + BigInt(s.charCodeAt(i) - 48);
    i += 1;
  }
  return [x, s.slice(i)];
}

// Go's leadingFraction: the leading [0-9]* of s and its scale, precision dropped past int64.
function leadingFraction(s) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  let i = 0;
  while (i < s.length && isDigit(s[i])) {
    if (x > (MAX_MAGNITUDE - 1n) / 10n) overflow = true;
    if (!overflow) {
      x = x * 10n + BigInt(s.charCodeAt(i) - 48);
      scale *= 10;
    }
    i += 1;
  }
  return [x, scale, s.slice(i)];
}

// One Go segment at the head of s: [nanoseconds, rest], or an error message string.
function goSegment(s, orig) {
  if (s[0] !== '.' && !isDigit(s[0])) return invalid(orig);
  const head = leadingInt(s);
  if (head === null) return invalid(orig);
  let [v, rest] = head;
  const pre = rest.length !== s.length;
  let f = 0n;
  let scale = 1;
  let post = false;
  if (rest.startsWith('.')) {
    const before = rest.length;
    [f, scale, rest] = leadingFraction(rest.slice(1));
    post = rest.length !== before - 1;
  }
  if (!pre && !post) return invalid(orig);
  let i = 0;
  while (i < rest.length && rest[i] !== '.' && !isDigit(rest[i])) i += 1;
  if (i === 0) return `time: missing unit in duration ${quote(orig)}`;
  const unit = UNITS.get(rest.slice(0, i));
  if (unit === undefined) return `time: unknown unit ${quote(rest.slice(0, i))} in duration ${quote(orig)}`;
  if (v > MAX_MAGNITUDE / unit) return invalid(orig);
  v *= unit;
  if (f > 0n) v += BigInt(Math.trunc(Number(f) * (Number(unit) / scale)));
  return [v, rest.slice(i)];
}

// Go's time.ParseDuration: signed nanoseconds as a bigint, or an error message string.
function goDuration(orig) {
  let s = orig;
  let neg = false;
  if (s.startsWith('-') || s.startsWith('+')) {
    neg = s[0] === '-';
    s = s.slice(1);
  }
  if (s === '0') return 0n;
  if (s === '') return invalid(orig);
  let total = 0n;
  while (s !== '') {
    const segment = goSegment(s, orig);
    if (typeof segment === 'string') return segment;
    total += segment[0];
    if (total > MAX_MAGNITUDE) return invalid(orig);
    s = segment[1];
  }
  if (!neg && total > MAX_MAGNITUDE - 1n) return invalid(orig);
  return neg ? -total : total;
}

// strconv.FormatFloat(hours, 'f', -1, 64): the shortest decimal that round-trips, never in
// exponent form. JavaScript's String of a double is the same shortest decimal, in exponent
// form only outside [1e-6, 1e21), which is expanded here digit for digit.
function formatHours(hours) {
  if (!Number.isFinite(hours)) return hours > 0 ? '+Inf' : '-Inf';
  const text = String(hours);
  if (!text.includes('e')) return text;
  const [mantissa, expText] = text.split('e');
  const exp = Number(expText);
  const sign = mantissa.startsWith('-') ? '-' : '';
  const bare = mantissa.replace('-', '');
  const digits = bare.replace('.', '');
  const point = bare.split('.')[0].length + exp;
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

// OPA's rewrite of a string holding d, w or y, or null when its grammar or ParseFloat refuses.
function rewritten(s) {
  let rest = s;
  let out = '';
  if (rest.startsWith('-') || rest.startsWith('+')) {
    out = rest[0];
    rest = rest.slice(1);
  }
  if (rest === '') return null;
  while (rest !== '') {
    const m = SEGMENT.exec(rest);
    if (m === null) return null;
    const coeff = EXTENDED.get(m[2]);
    if (coeff === undefined) {
      out += m[0];
    } else {
      const value = Number(m[1]);
      if (!/^[0-9]*\.?[0-9]*$/.test(m[1]) || m[1] === '.' || !Number.isFinite(value)) return null;
      out += `${formatHours(value * coeff)}h`;
    }
    rest = rest.slice(m[0].length);
  }
  return out;
}

// OPA's parseExtendedDuration: signed nanoseconds as a bigint, or an error message string.
function parseDuration(s) {
  if (s === '') return invalid(s);
  if (!/[dwy]/.test(s)) return goDuration(s);
  const text = rewritten(s);
  if (text === null) return invalid(s);
  const result = goDuration(text);
  if (typeof result !== 'string') return result;
  const cut = result.lastIndexOf(' ');
  return cut === -1 ? result : `${result.slice(0, cut)} ${quote(s)}`;
}

function parseDurationNs([value]) {
  operandOf(NAME, 1, value, 'string');
  const result = parseDuration(value);
  if (typeof result === 'string') throw builtinError(NAME, result);
  return num(result);
}

defineBuiltin(NAME, { fn: parseDurationNs });
