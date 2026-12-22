// L094-duration: time.parse_duration_ns (Go's time.ParseDuration). Its row is in DESIGN.md "Leaves".
//
// OPA's builtin (topdown/time.go) is Go's time.ParseDuration, which reads a signed sequence of decimal
// numbers, each with a unit, and answers the sum in nanoseconds as an int64. Go's units are ns, us,
// µs, μs, ms, s, m and h; OPA adds d (24 hours), w (7 days) and y (365 days). A number may carry a
// fraction, written with a point or a comma, and a fraction is applied at nanosecond precision and
// truncated, as Go does. The sum must fit an int64: an overflow, a number with no unit, an unknown
// unit and a string that is not a duration at all are all errors, in Go's words, which the evaluator
// turns into undefined unless strict is set.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const HOUR = 3600n * 1000000000n;
const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n],
  ['μs', 1000n],
  ['ms', 1000000n],
  ['s', 1000000000n],
  ['m', 60n * 1000000000n],
  ['h', HOUR],
  ['d', 24n * HOUR],
  ['w', 7n * 24n * HOUR],
  ['y', 365n * 24n * HOUR],
]);

const MAX = (1n << 63n) - 1n;
const MIN = -(1n << 63n);

const quote = (text) => `"${text}"`;
const invalid = (name, text) => builtinError(name, `time: invalid duration ${quote(text)}`);

// The digits at the front of `text`, as a bigint, and the rest.
function leadingInt(text) {
  let i = 0;
  while (i < text.length && text[i] >= '0' && text[i] <= '9') i += 1;
  return [i === 0 ? null : BigInt(text.slice(0, i)), text.slice(i)];
}

// A unit's letters at the front of `text`, and the rest.
function leadingUnit(text) {
  let i = 0;
  while (i < text.length && !(text[i] >= '0' && text[i] <= '9') && text[i] !== '.') i += 1;
  return [text.slice(0, i), text.slice(i)];
}

// The value of one number with its unit, in nanoseconds: `whole`, plus `fraction` / 10^digits of the unit.
function value(name, text, whole, fraction, digits, unit) {
  const scale = UNITS.get(unit);
  if (scale === undefined) throw builtinError(name, `time: unknown unit ${quote(unit)} in duration ${quote(text)}`);
  if (digits === 0) return whole * scale;
  const part = (BigInt(fraction) * scale) / 10n ** BigInt(digits);
  return whole * scale + part;
}

function parse(name, text) {
  if (text === '0') return 0n;
  let rest = text;
  let sign = 1n;
  if (rest[0] === '-' || rest[0] === '+') {
    if (rest[0] === '-') sign = -1n;
    rest = rest.slice(1);
  }
  if (rest === '0') return 0n;
  if (rest === '') throw invalid(name, text);
  let total = 0n;
  while (rest !== '') {
    const [whole, afterWhole] = leadingInt(rest);
    if (whole === null) throw invalid(name, text);
    let fraction = 0;
    let digits = 0;
    let after = afterWhole;
    if (after[0] === '.' || after[0] === ',') {
      after = after.slice(1);
      const [fractionText, tail] = leadingInt(after);
      if (fractionText === null) throw invalid(name, text);
      fraction = Number(fractionText);
      digits = after.length - tail.length;
      after = tail;
    }
    const [unit, tail] = leadingUnit(after);
    if (unit === '') throw builtinError(name, `time: missing unit in duration ${quote(text)}`);
    total += value(name, text, whole, fraction, digits, unit);
    if (total > MAX || total < MIN) throw invalid(name, text);
    rest = tail;
  }
  total *= sign;
  if (total > MAX || total < MIN) throw invalid(name, text);
  return total;
}

defineBuiltin('time.parse_duration_ns', {
  fn: ([value]) => num(parse('time.parse_duration_ns', operandOf('time.parse_duration_ns', 1, value, 'string'))),
});
