// L094-duration: time.parse_duration_ns. Expected outcomes are OPA v1.23.0's: Go's time.ParseDuration,
// with d/w/y segments rewritten to hours through a float64 before Go's parser sees them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := time.parse_duration_ns(<arg>)`, or undefined when the query is undefined.
// A string argument is written as a Rego string literal; anything else is query text as it stands.
const valueOf = (arg, input) => {
  const expr = typeof arg === 'string' && arg.startsWith('input') ? arg : JSON.stringify(arg);
  const out = rego({ query: `x := time.parse_duration_ns(${expr})`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (arg, expected) => assert.equal(valueOf(arg), expected, JSON.stringify(arg));
// The error a strict query raises for `arg`, by code and whole message.
const fails = (arg, code, message, input) => {
  const expr = typeof arg === 'string' && arg.startsWith('input') ? arg : JSON.stringify(arg);
  assert.throws(() => rego({ query: `x := time.parse_duration_ns(${expr})`, input, strict: true }), (err) => {
    assert.equal(err.code, code, JSON.stringify(arg));
    assert.equal(err.message, message, JSON.stringify(arg));
    return true;
  });
};
const invalid = (s, quoted = JSON.stringify(s)) =>
  fails(s, 'eval_builtin_error', `time.parse_duration_ns: time: invalid duration ${quoted}`);

test('the examples: compound, fractional, signed and extended units', () => {
  is('100ms', '100000000');
  is('1h30m', '5400000000000');
  is('1.5h', '5400000000000');
  is('1d', '86400000000000');
  is('1w', '604800000000000');
  is('1d2h', '93600000000000');
  is('1y', '31536000000000000'); // a year is 365 days
  is('-1h', '-3600000000000');
  is('0', '0');
  is('9223372036854775807ns', '9223372036854775807');
  assert.equal(valueOf('9223372036854775808ns'), undefined); // overflow is undefined, not strict
  assert.equal(valueOf('1'), undefined); // a missing unit likewise
});

test("Go's grammar: signs, fractions, both micro signs, repeats in any order", () => {
  is('+0', '0');
  is('-0', '0');
  is('0s', '0');
  is('+1h', '3600000000000');
  is('2h45m', '9900000000000');
  is('-1.5h', '-5400000000000');
  is('.5s', '500000000');
  is('5.s', '5000000000');
  is('1us', '1000');
  is('1µs', '1000'); // U+00B5
  is('1μs', '1000'); // U+03BC
  is('1.9ns', '1');
  is('.9ns', '0');
  is('30m1h', '5400000000000');
  is('0001h', '3600000000000');
});

test('the int64 range, and the fraction precision Go keeps', () => {
  is('-9223372036854775808ns', '-9223372036854775808');
  is('9223372036854775807.9ns', '9223372036854775807');
  invalid('9223372036854775808ns');
  invalid('-9223372036854775809ns');
  invalid('2562048h');
  // leadingFraction stops accumulating at 18 nines; the float64 contribution rounds up to a second.
  is('0.999999999999999999999s', '1000000000');
  is('0.0000000001s', '0');
  is(`0.${'0'.repeat(400)}1s`, '0');
});

test("Go's errors, quoted as the time package quotes", () => {
  invalid('');
  invalid('-');
  invalid('.s');
  invalid(' 1h');
  fails('1', 'eval_builtin_error', 'time.parse_duration_ns: time: missing unit in duration "1"');
  fails('00', 'eval_builtin_error', 'time.parse_duration_ns: time: missing unit in duration "00"');
  fails('1.5', 'eval_builtin_error', 'time.parse_duration_ns: time: missing unit in duration "1.5"');
  fails('1x', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit "x" in duration "1x"');
  fails('1D', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit "D" in duration "1D"');
  fails('1h ', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit "h " in duration "1h "');
  fails('1h-30m', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit "h-" in duration "1h-30m"');
  // Non-ASCII and control bytes are \xNN here, not strconv.Quote's printable text.
  fails('1é', 'eval_builtin_error',
    'time.parse_duration_ns: time: unknown unit "\\xc3\\xa9" in duration "1\\xc3\\xa9"');
  fails('1\nx', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit "\\x0ax" in duration "1\\x0ax"');
});

test('extended units are rewritten to hours through a float64', () => {
  is('1.5d', '129600000000000');
  is('.5d', '43200000000000');
  is('5.d', '432000000000000');
  is('2w3d', '1468800000000000');
  is('-1d', '-86400000000000');
  is('292y', '9208512000000000000');
  is('1µs1d', '86400000001000');
  is('0.1d', '8640000000000');
  is('0.123456789012345678d', '10666666570666');
  is(`0.${'0'.repeat(400)}1d`, '0'); // ParseFloat underflows to zero, which is no error
  invalid('293y');
  invalid('1000000000000000000000d');
  invalid(`${'9'.repeat(400)}d`); // ParseFloat itself overflows
});

test("the extended path's errors quote the original, as %q quotes it", () => {
  invalid('1.2.3d');
  invalid('.d');
  invalid('1day');
  invalid('1d2');
  invalid('1μs1d'); // Greek mu reads only until a d/w/y appears
  fails('1x1d', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit "x" in duration "1x1d"');
  fails('1e2d', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit "e" in duration "1e2d"');
  fails('1.5.2h1d', 'eval_builtin_error', 'time.parse_duration_ns: time: missing unit in duration "1.5.2h1d"');
  // The same é the time package escapes is kept printable by %q.
  invalid('1é1d', '"1é1d"');
});

test('a non-string operand is a type error, undefined without strict', () => {
  assert.equal(valueOf('input', '1'), undefined);
  fails('input', 'eval_type_error', 'time.parse_duration_ns: operand 1 must be string but got number', '1');
  fails('input', 'eval_type_error', 'time.parse_duration_ns: operand 1 must be string but got boolean', 'true');
  fails('input', 'eval_type_error', 'time.parse_duration_ns: operand 1 must be string but got array', '[]');
});
