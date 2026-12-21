// L094-duration: time.parse_duration_ns (Go's time.ParseDuration). Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 extends Go's units with d (24h), w (7d) and y (365d). The grammar is Go's: an optional
// sign, then one or more <number><unit> parts, the number a decimal with an optional fraction; a bare
// "0" (signed or not) is zero. The result is nanoseconds as an exact integer, refusing anything outside
// int64, with Go's error messages.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const SECOND = 1000000000n;
const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n],
  ['μs', 1000n],
  ['ms', 1000000n],
  ['s', SECOND],
  ['m', 60n * SECOND],
  ['h', 3600n * SECOND],
  ['d', 24n * 3600n * SECOND],
  ['w', 7n * 24n * 3600n * SECOND],
  ['y', 365n * 24n * 3600n * SECOND],
]);

const MAX = 9223372036854775807n;

function parseDuration(text) {
  const original = text;
  let rest = text;
  let negative = false;
  if (rest.startsWith('-') || rest.startsWith('+')) {
    negative = rest[0] === '-';
    rest = rest.slice(1);
  }
  if (rest === '0') return 0n;
  if (rest === '') throw builtinError('time.parse_duration_ns', `time: invalid duration ${JSON.stringify(original)}`);
  let total = 0n;
  while (rest !== '') {
    const match = /^([0-9]+(?:\.[0-9]*)?|\.[0-9]+)/.exec(rest);
    if (match === null) {
      throw builtinError('time.parse_duration_ns', `time: invalid duration ${JSON.stringify(original)}`);
    }
    const numberText = match[1];
    rest = rest.slice(numberText.length);
    const unitMatch = /^[^0-9.]+/.exec(rest);
    if (unitMatch === null) {
      throw builtinError('time.parse_duration_ns', `time: missing unit in duration ${JSON.stringify(original)}`);
    }
    const unit = unitMatch[0];
    rest = rest.slice(unit.length);
    const scale = UNITS.get(unit);
    if (scale === undefined) {
      throw builtinError(
        'time.parse_duration_ns',
        `time: unknown unit ${JSON.stringify(unit)} in duration ${JSON.stringify(original)}`,
      );
    }
    const dot = numberText.indexOf('.');
    const whole = dot < 0 ? numberText : numberText.slice(0, dot) || '0';
    const fraction = dot < 0 ? '' : numberText.slice(dot + 1);
    let value = BigInt(whole) * scale;
    if (fraction !== '') {
      value += (BigInt(fraction) * scale) / (10n ** BigInt(fraction.length));
    }
    total += value;
    if (total > MAX + 1n) {
      throw builtinError('time.parse_duration_ns', `time: invalid duration ${JSON.stringify(original)}`);
    }
  }
  const signed = negative ? -total : total;
  if (signed > MAX || signed < -MAX - 1n) {
    throw builtinError('time.parse_duration_ns', `time: invalid duration ${JSON.stringify(original)}`);
  }
  return signed;
}

defineBuiltin('time.parse_duration_ns', {
  fn: (args) => num(parseDuration(operandOf('time.parse_duration_ns', 1, args[0], 'string'))),
});
