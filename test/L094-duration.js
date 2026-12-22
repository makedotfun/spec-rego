// L094-duration: time.parse_duration_ns (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's,
// which are Go's time.ParseDuration plus the d, w and y units.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, strict = false) => {
  const rows = JSON.parse(rego({ query, strict }));
  return rows.length === 0 ? undefined : rows[0].bindings?.x;
};
const ns = (text, strict = false) => value(`x := time.parse_duration_ns(${JSON.stringify(text)})`, strict);

test('a duration reads its unit in nanoseconds', () => {
  assert.equal(ns('100ms'), 100000000);
  assert.equal(ns('1s'), 1000000000);
  assert.equal(ns('1m'), 60000000000);
  assert.equal(ns('1h'), 3600000000000);
  assert.equal(ns('1us'), 1000);
  assert.equal(ns('1µs'), 1000);
  assert.equal(ns('1μs'), 1000);
  assert.equal(ns('1ns'), 1);
});

test('a duration adds its terms', () => {
  assert.equal(ns('1h30m'), 5400000000000);
  assert.equal(ns('2h45m30s'), 9930000000000);
  assert.equal(ns('1m30s'), 90000000000);
  assert.equal(ns('1h0m0s'), 3600000000000);
});

test('a fraction is applied at nanosecond precision', () => {
  assert.equal(ns('1.5h'), 5400000000000);
  assert.equal(ns('0.5s'), 500000000);
  assert.equal(ns('1.5s'), 1500000000);
  assert.equal(ns('0.000000001s'), 1);
  assert.equal(ns('0.0000000001s'), 0);
  assert.equal(ns('1,5h'), 5400000000000);
});

test('the day, week and year units are OPA extensions', () => {
  assert.equal(ns('1d'), 86400000000000);
  assert.equal(ns('1w'), 604800000000000);
  assert.equal(ns('1d2h'), 93600000000000);
  assert.equal(ns('1y'), 31536000000000000);
});

test('a sign and a plain zero', () => {
  assert.equal(ns('-1h'), -3600000000000);
  assert.equal(ns('+1h'), 3600000000000);
  assert.equal(ns('-1h30m'), -5400000000000);
  assert.equal(ns('0'), 0);
  assert.equal(ns('-0'), 0);
});

test('the widest int64 is answered exactly', () => {
  const text = (duration) => value(`x := sprintf("%v", [time.parse_duration_ns(${JSON.stringify(duration)})])`);
  assert.equal(text('9223372036854775807ns'), '9223372036854775807');
  assert.equal(text('1y'), '31536000000000000');
  assert.equal(text('1w'), '604800000000000');
});

test('an overflow or a malformed duration is undefined unless strict', () => {
  for (const text of ['9223372036854775808ns', '-9223372036854775808ns', '1', 'abc', '', '1x', 'h', '1..2s', '1.2.3s', '--1h']) {
    assert.equal(ns(text), undefined, text);
  }
});

test('a malformed duration is refused in strict mode, in Go words', () => {
  const message = (text) => {
    try {
      rego({ query: `x := time.parse_duration_ns(${JSON.stringify(text)})`, strict: true });
      return null;
    } catch (err) {
      return err.message;
    }
  };
  assert.match(message('1'), /time\.parse_duration_ns: time: missing unit in duration "1"/);
  assert.match(message('1x'), /time\.parse_duration_ns: time: unknown unit "x" in duration "1x"/);
  assert.match(message('9223372036854775808ns'), /time\.parse_duration_ns: time: invalid duration "9223372036854775808ns"/);
  assert.match(message('abc'), /time\.parse_duration_ns: time: invalid duration "abc"/);
});
