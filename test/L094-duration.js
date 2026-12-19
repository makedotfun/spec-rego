// L094-duration: time.parse_duration_ns (Go's time.ParseDuration) (DESIGN.md "Leaves"). Expected outcomes
// are OPA v1.23.0's: Go's grammar and int64 range with OPA's d, w and y units, and Go's error messages
// under eval_builtin_error, raised in strict mode and undefined otherwise.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const ns = (s) => bound(`x := time.parse_duration_ns("${s}")`);

test('units, compounds, fractions and signs', () => {
  assert.deepEqual(ns('100ms'), [100000000]);
  assert.deepEqual(ns('1h30m'), [5400000000000]);
  assert.deepEqual(ns('1.5h'), [5400000000000]);
  assert.deepEqual(ns('.5s'), [500000000]);
  assert.deepEqual(ns('1d'), [86400000000000]);
  assert.deepEqual(ns('1w'), [604800000000000]);
  assert.deepEqual(ns('1d2h'), [93600000000000]);
  assert.deepEqual(ns('-1h'), [-3600000000000]);
  assert.deepEqual(ns('+2m45s'), [165000000000]);
  assert.deepEqual(ns('0'), [0]);
  assert.deepEqual(ns('-0'), [0]);
  assert.deepEqual(ns('0s'), [0]);
  assert.deepEqual(ns('1us'), [1000]);
  assert.deepEqual(ns('1µs'), [1000]);
  assert.deepEqual(ns('1μs'), [1000]);
  assert.deepEqual(ns('300ms'), [300000000]);
  assert.deepEqual(bound('x := sprintf("%v", [time.parse_duration_ns("1y")])'), ['31536000000000000']);
  assert.deepEqual(bound('x := sprintf("%v", [time.parse_duration_ns("9223372036854775807ns")])'),
    ['9223372036854775807']);
});

test('overflow, a missing unit and an unknown unit are undefined, then strict errors', () => {
  assert.deepEqual(ns('9223372036854775808ns'), []);
  assert.deepEqual(ns('1'), []);
  assert.deepEqual(ns(''), []);
  assert.deepEqual(ns('1x'), []);
  assert.deepEqual(ns('-'), []);
  assert.deepEqual(ns('1.5.2s'), []);
  assert.deepEqual(ns('s'), []);
  const strict = (s) => () => rego({ query: `x := time.parse_duration_ns("${s}")`, strict: true });
  assert.throws(strict('1'), {
    name: 'RegoError', code: 'eval_builtin_error',
    message: 'time.parse_duration_ns: time: missing unit in duration "1"',
  });
  assert.throws(strict('1x'), {
    name: 'RegoError', code: 'eval_builtin_error',
    message: 'time.parse_duration_ns: time: unknown unit "x" in duration "1x"',
  });
  assert.throws(strict(''), {
    name: 'RegoError', code: 'eval_builtin_error',
    message: 'time.parse_duration_ns: time: invalid duration ""',
  });
  assert.throws(strict('9223372036854775808ns'), {
    name: 'RegoError', code: 'eval_builtin_error',
    message: 'time.parse_duration_ns: time: invalid duration "9223372036854775808ns"',
  });
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  assert.deepEqual(bound('x := time.parse_duration_ns(input.foo)', { input: '{"foo":5}' }), []);
  assert.throws(() => rego({ query: 'x := time.parse_duration_ns(input.foo)', input: '{"foo":5}', strict: true }), {
    name: 'RegoError',
    code: 'eval_type_error',
    message: 'time.parse_duration_ns: operand 1 must be string but got number',
  });
});
