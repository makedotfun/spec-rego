// L094-duration: time.parse_duration_ns. Expected outcomes are OPA v1.23.0's: Go's
// time.ParseDuration for strings without d/w/y, and OPA's extended-unit rewrite to hours
// (d = 24h, w = 168h, y = 8760h) before it for strings with them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) =>
  JSON.parse(rego({ query, ...extra })).map((row) => row.bindings ?? {});
const value = (s) => bindings(`x := time.parse_duration_ns(${JSON.stringify(s)})`).map((row) => row.x);
const raw = (s) => rego({ query: `x := time.parse_duration_ns(${JSON.stringify(s)})` });
const fails = (s, message) => {
  assert.deepEqual(value(s), [], `${s} loose`);
  assert.throws(
    () => rego({ query: `x := time.parse_duration_ns(${JSON.stringify(s)})`, strict: true }),
    (err) => {
      assert.deepEqual(
        [err.name, err.code, err.message],
        ['RegoError', 'eval_builtin_error', `time.parse_duration_ns: ${message}`],
      );
      return true;
    },
    s,
  );
};

test('standard Go units, compounds, fractions and signs', () => {
  assert.deepEqual(value('100ms'), [100000000]);
  assert.deepEqual(value('1h30m'), [5400000000000]);
  assert.deepEqual(value('1.5h'), [5400000000000]);
  assert.deepEqual(value('-1h'), [-3600000000000]);
  assert.deepEqual(value('+2s'), [2000000000]);
  assert.deepEqual(value('.5s'), [500000000]);
  assert.deepEqual(value('1.s'), [1000000000]);
  assert.deepEqual(value('1us'), [1000]);
  assert.deepEqual(value('1µs'), [1000]);
  assert.deepEqual(value('1μs'), [1000]);
  assert.deepEqual(value('0'), [0]);
  assert.deepEqual(value('-0'), [0]);
  assert.deepEqual(value('0s'), [0]);
  assert.deepEqual(value('1.5ns'), [1]);
  assert.deepEqual(value('2m3s4ms'), [123004000000]);
});

test('extended d, w and y units rewrite to hours', () => {
  assert.deepEqual(value('1d'), [86400000000000]);
  assert.deepEqual(value('1w'), [604800000000000]);
  assert.deepEqual(value('1d2h'), [93600000000000]);
  assert.deepEqual(value('1.5d'), [129600000000000]);
  assert.deepEqual(value('.5d'), [43200000000000]);
  assert.deepEqual(value('-1w'), [-604800000000000]);
  assert.ok(raw('1y').includes('"x":31536000000000000'));
  assert.deepEqual(value('0d'), [0]);
});

test('int64 bounds are exact', () => {
  assert.ok(raw('9223372036854775807ns').includes('"x":9223372036854775807'));
  assert.ok(raw('-9223372036854775808ns').includes('"x":-9223372036854775808'));
  fails('9223372036854775808ns', 'time: invalid duration "9223372036854775808ns"');
  fails('-9223372036854775809ns', 'time: invalid duration "-9223372036854775809ns"');
  fails('10000000000h', 'time: invalid duration "10000000000h"');
  fails('300y', 'time: invalid duration "300y"');
});

test('refused durations carry Go\u2019s messages', () => {
  fails('', 'time: invalid duration ""');
  fails('1', 'time: missing unit in duration "1"');
  fails('1.5', 'time: missing unit in duration "1.5"');
  fails('1x', 'time: unknown unit "x" in duration "1x"');
  fails('.s', 'time: invalid duration ".s"');
  fails('s', 'time: invalid duration "s"');
  fails('1.5.2h', 'time: missing unit in duration "1.5.2h"');
  fails('1.5.2d', 'time: invalid duration "1.5.2d"');
  fails('.d', 'time: invalid duration ".d"');
  fails('0d0', 'time: invalid duration "0d0"');
  fails('1d1x', 'time: unknown unit "x" in duration "1d1x"');
  fails('1 d', 'time: invalid duration "1 d"');
});

test('a non-string operand is a type error', () => {
  assert.throws(
    () => rego({ query: 'x := time.parse_duration_ns(input)', input: '5', strict: true }),
    (err) => {
      assert.deepEqual(
        [err.code, err.message],
        ['eval_type_error', 'time.parse_duration_ns: operand 1 must be string but got number'],
      );
      return true;
    },
  );
});
