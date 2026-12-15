// L094-duration: time.parse_duration_ns. Expected outcomes are OPA v1.23.0's: Go's time.ParseDuration
// with OPA's d, w and y units, nanoseconds in an int64.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings.x);
const value = (s) => run(`x = time.parse_duration_ns(${JSON.stringify(s)})`)[0];
const text = (s) => rego({ query: `x = time.parse_duration_ns(${JSON.stringify(s)})` });
const fails = (s, message) => {
  assert.throws(
    () => run(`x = time.parse_duration_ns(${JSON.stringify(s)})`, { strict: true }),
    (err) => {
      assert.equal(err.code, 'eval_builtin_error');
      assert.equal(err.message, message);
      return true;
    },
  );
};

test('units, compounds, fractions and signs', () => {
  assert.equal(value('1ns'), 1);
  assert.equal(value('1us'), 1000);
  assert.equal(value('1µs'), 1000);
  assert.equal(value('1μs'), 1000);
  assert.equal(value('100ms'), 100000000);
  assert.equal(value('1s'), 1000000000);
  assert.equal(value('1m'), 60000000000);
  assert.equal(value('1h'), 3600000000000);
  assert.equal(value('1d'), 86400000000000);
  assert.equal(value('1w'), 604800000000000);
  assert.equal(value('1y'), 31536000000000000);
  assert.equal(value('1h30m'), 5400000000000);
  assert.equal(value('2h45m'), 9900000000000);
  assert.equal(value('1d2h'), 93600000000000);
  assert.equal(value('1.5h'), 5400000000000);
  assert.equal(value('-1.5h'), -5400000000000);
  assert.equal(value('+1h'), 3600000000000);
  assert.equal(value('.5s'), 500000000);
  assert.equal(value('1.s'), 1000000000);
  assert.equal(value('0.000000001s'), 1);
  assert.equal(value('1.0000000005s'), 1000000000); // fraction truncates below a nanosecond
  assert.equal(value('0'), 0);
  assert.equal(value('-0'), 0);
  assert.equal(value('+0'), 0);
  assert.equal(value('0s'), 0);
});

test('the int64 nanosecond bound is exact', () => {
  assert.ok(text('9223372036854775807ns').includes('9223372036854775807'));
  assert.ok(text('-9223372036854775807ns').includes('-9223372036854775807'));
  fails('9223372036854775808ns', 'time.parse_duration_ns: time: invalid duration "9223372036854775808ns"');
  fails('9223372036854775807ns1ns', 'time.parse_duration_ns: time: invalid duration "9223372036854775807ns1ns"');
  fails('10000000000y', 'time.parse_duration_ns: time: invalid duration "10000000000y"');
  // Non-strict, overflow leaves the call undefined.
  assert.deepEqual(run('x = time.parse_duration_ns("9223372036854775808ns")'), []);
});

test('Go\u2019s error words', () => {
  fails('', 'time.parse_duration_ns: time: invalid duration ""');
  fails('-', 'time.parse_duration_ns: time: invalid duration "-"');
  fails('abc', 'time.parse_duration_ns: time: invalid duration "abc"');
  fails('.s', 'time.parse_duration_ns: time: invalid duration ".s"');
  fails('1', 'time.parse_duration_ns: time: missing unit in duration "1"');
  fails('1.5', 'time.parse_duration_ns: time: missing unit in duration "1.5"');
  fails('1.5.5s', 'time.parse_duration_ns: time: missing unit in duration "1.5.5s"');
  fails('1x', 'time.parse_duration_ns: time: unknown unit "x" in duration "1x"');
  fails('1h-30m', 'time.parse_duration_ns: time: unknown unit "h-" in duration "1h-30m"');
  fails('1 h', 'time.parse_duration_ns: time: unknown unit " h" in duration "1 h"');
});
