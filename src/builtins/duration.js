// L094-duration: time.parse_duration_ns (Go's time.ParseDuration). Its row is in DESIGN.md
// "Leaves".
//
// OPA's duration parser is Go's, with three units Go does not have: a signed sequence of
// decimal numbers, each with an optional fraction and a unit suffix, summed in nanoseconds.
// The units are ns, us, µs (U+00B5) and μs (U+03BC), ms, s, m, h, and OPA's d (24h), w (7d)
// and y (365d, ignoring leap days). Components may repeat and come in any order. A bare "0"
// (signed or not) is the one unitless form; "00", "0.0" and "1" are a missing unit. A number
// may be ".5" or "1.", but a component with no digit at all (".h") is invalid.
//
// The magnitude is accumulated as an unsigned count capped at 2^63, so the largest positive
// answer is 9223372036854775807 and the most negative is -9223372036854775808:
// "-9223372036854775808ns" and "-2562047h47m16.854775808s" parse, their positive twins do
// not. An integer part past 2^63 is invalid before its unit is even read. A fraction is
// accumulated only while it fits (further digits are read and dropped, so
// "0.100000000000000000000h" is exactly six minutes), and its contribution is
// float64(fraction) * (float64(unit) / scale) truncated, as Go computes it: that rounding,
// not exact decimal arithmetic, decides the last nanoseconds of a long fraction of a
// large unit.
//
// Errors are Go's, under the builtin's name: `time: invalid duration "<s>"` for a malformed
// or overflowing text, `time: missing unit in duration "<s>"` when a number is followed by
// a digit, a point or the end, and `time: unknown unit "<u>" in duration "<s>"` where <u>
// is everything up to the next digit or point (so "1 h" has the unknown unit " h"). The
// quoted texts are Go-quoted. A non-string operand is the usual operand type error.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const NAME = 'time.parse_duration_ns';
const LIMIT = 1n << 63n;

const UNITS = {
  ns: 1n,
  us: 1000n,
  'µs': 1000n,
  'μs': 1000n,
  ms: 1000000n,
  s: 1000000000n,
  m: 60000000000n,
  h: 3600000000000n,
  d: 86400000000000n,
  w: 604800000000000n,
  y: 31536000000000000n,
};

const isDigit = (ch) => ch >= '0' && ch <= '9';

function fail(message) {
  throw builtinError(NAME, message);
}

const invalid = (text) => fail(`time: invalid duration ${quote(text)}`);

// The integer part at `start`: its value (capped once past the limit), whether any digit
// was read, whether it overflowed 2^63, and where it ends.
function readInteger(text, start) {
  let value = 0n;
  let overflow = false;
  let i = start;
  while (i < text.length && isDigit(text[i])) {
    if (!overflow) {
      value = value * 10n + BigInt(text[i]);
      if (value > LIMIT) overflow = true;
    }
    i += 1;
  }
  return { value, digits: i > start, overflow, next: i };
}

// The fraction digits at `start` (just past the point): the accumulated numerator and its
// scale, whether any digit was read, and where they end. Digits past the point where the
// numerator would pass 2^63 are consumed but not accumulated, scale included.
function readFraction(text, start) {
  let value = 0n;
  let scale = 1;
  let stopped = false;
  let i = start;
  while (i < text.length && isDigit(text[i])) {
    if (!stopped) {
      const next = value * 10n + BigInt(text[i]);
      if (value > (LIMIT - 1n) / 10n || next > LIMIT) stopped = true;
      else {
        value = next;
        scale *= 10;
      }
    }
    i += 1;
  }
  return { value, scale, digits: i > start, next: i };
}

// One component at `start`: its nanoseconds and where it ends. `text` is the whole input,
// for the error messages.
function readComponent(text, start) {
  if (text[start] !== '.' && !isDigit(text[start])) invalid(text);
  const whole = readInteger(text, start);
  if (whole.overflow) invalid(text);
  let i = whole.next;
  let fraction = { value: 0n, scale: 1, digits: false };
  if (text[i] === '.') {
    fraction = readFraction(text, i + 1);
    i = fraction.next;
  }
  if (!whole.digits && !fraction.digits) invalid(text);
  const unitStart = i;
  while (i < text.length && !isDigit(text[i]) && text[i] !== '.') i += 1;
  if (i === unitStart) fail(`time: missing unit in duration ${quote(text)}`);
  const unitText = text.slice(unitStart, i);
  const unit = UNITS[unitText];
  if (unit === undefined) {
    fail(`time: unknown unit ${quote(unitText)} in duration ${quote(text)}`);
  }
  if (whole.value > LIMIT / unit) invalid(text);
  let value = whole.value * unit;
  if (fraction.value > 0n) {
    value += BigInt(Math.trunc(Number(fraction.value) * (Number(unit) / fraction.scale)));
    if (value > LIMIT) invalid(text);
  }
  return { value, next: i };
}

// The nanoseconds `text` names, as a bigint in the int64 range.
function parseDuration(text) {
  let i = 0;
  let negative = false;
  if (text[i] === '-' || text[i] === '+') {
    negative = text[i] === '-';
    i += 1;
  }
  if (i === text.length) invalid(text);
  if (text.slice(i) === '0') return 0n;
  let total = 0n;
  while (i < text.length) {
    const component = readComponent(text, i);
    total += component.value;
    if (total > LIMIT) invalid(text);
    i = component.next;
  }
  if (!negative && total > LIMIT - 1n) invalid(text);
  return negative ? -total : total;
}

defineBuiltin(NAME, {
  fn: ([value]) => num(parseDuration(operandOf(NAME, 1, value, 'string'))),
});
