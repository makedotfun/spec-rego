// L094-duration: time.parse_duration_ns. Expected outcomes are OPA v1.23.0's: Go's
// time.ParseDuration with OPA's d, w and y units added.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := time.parse_duration_ns(<s>)`'s value, or undefined when undefined.
const valueOf = (s) => {
  const out = rego({ query: `x := time.parse_duration_ns(${JSON.stringify(s)})` });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (s, expected) => assert.equal(valueOf(s), expected, s);
// The error the call raises under strict builtin errors, by code and whole message.
const fails = (s, message) => {
  assert.throws(
    () => rego({ query: `x := time.parse_duration_ns(${JSON.stringify(s)})`, strict: true }),
    (err) => {
      assert.equal(err.code, 'eval_builtin_error', s);
      assert.equal(err.message, `time.parse_duration_ns: ${message}`, s);
      return true;
    },
  );
};
const invalid = (s) => fails(s, `time: invalid duration ${JSON.stringify(s)}`);

test('every unit, including both micro signs and OPA\'s d, w, y', () => {
  is('1ns', '1');
  is('1us', '1000');
  is('1µs', '1000');
  is('1μs', '1000');
  is('1ms', '1000000');
  is('1s', '1000000000');
  is('1m', '60000000000');
  is('1h', '3600000000000');
  is('1d', '86400000000000');
  is('1w', '604800000000000');
  is('1y', '31536000000000000');
});

test('compounds, repeats, any order, signs and fractions', () => {
  is('1h30m', '5400000000000');
  is('2m3.4s', '123400000000');
  is('1m1h', '3660000000000');
  is('1h1h', '7200000000000');
  is('1d2h', '93600000000000');
  is('1.5h', '5400000000000');
  is('1.5d', '129600000000000');
  is('.5s', '500000000');
  is('1.h', '3600000000000');
  is('-1h', '-3600000000000');
  is('+1h', '3600000000000');
  is('-1.5h30m', '-7200000000000');
  is('1.999999999s', '1999999999');
  is('0.0000000001s', '0');
  is('0.100000000000000000000h', '360000000000');
});

test('zero forms', () => {
  is('0', '0');
  is('-0', '0');
  is('+0', '0');
  is('0s', '0');
  is('-0.0s', '0');
  is('0h0m0s', '0');
});

test('the int64 ends', () => {
  is('9223372036854775807ns', '9223372036854775807');
  is('-9223372036854775808ns', '-9223372036854775808');
  is('-9223372036854775.808us', '-9223372036854775808');
  is('-2562047h47m16.854775808s', '-9223372036854775808');
  is('9223372036s854ms775us807ns', '9223372036854775807');
  invalid('9223372036854775808ns');
  invalid('9223372036854775.808us');
  invalid('-9223372036854775809ns');
  invalid('9223372036854775807ns1ns');
  invalid('293y');
  invalid('100000000000000000000ns');
  assert.equal(valueOf('9223372036854775808ns'), undefined);
});

test('missing and unknown units', () => {
  fails('1', 'time: missing unit in duration "1"');
  fails('00', 'time: missing unit in duration "00"');
  fails('0.0', 'time: missing unit in duration "0.0"');
  fails('1h30', 'time: missing unit in duration "1h30"');
  fails('1.5.2h', 'time: missing unit in duration "1.5.2h"');
  fails('1x', 'time: unknown unit "x" in duration "1x"');
  fails('1h30x', 'time: unknown unit "x" in duration "1h30x"');
  fails('1 h', 'time: unknown unit " h" in duration "1 h"');
  fails('1sec', 'time: unknown unit "sec" in duration "1sec"');
  fails('1H', 'time: unknown unit "H" in duration "1H"');
  assert.equal(valueOf('1'), undefined);
});

test('malformed texts', () => {
  invalid('');
  invalid('-');
  invalid('+');
  invalid('h');
  invalid('.h');
  invalid('-h');
  fails('1h 30m', 'time: unknown unit "h " in duration "1h 30m"');
  invalid(' 1h');
  fails('1h ', 'time: unknown unit "h " in duration "1h "');
});

test('a non-string is a type error', () => {
  assert.throws(
    () => rego({ query: 'x := time.parse_duration_ns(input)', input: '1', strict: true }),
    (err) => {
      assert.equal(err.code, 'eval_type_error');
      assert.equal(
        err.message,
        'time.parse_duration_ns: operand 1 must be string but got number',
      );
      return true;
    },
  );
});
