// L090-time-rfc3339: time.parse_rfc3339_ns in UTC, and civilOf(ns).
// Expected outcomes are OPA v1.23.0's (Go's time.Parse(time.RFC3339, value)).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { civilOf } from '../src/builtins/time-rfc3339.js';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, input: '{}', ...options });
// The nanoseconds as text: a JSON number of 19 digits does not survive JSON.parse.
const ns = (text) => {
  const out = run(`x := time.parse_rfc3339_ns(${JSON.stringify(text)})`);
  const m = /"x":(-?[0-9]+)/.exec(out);
  assert.ok(m, out);
  return m[1];
};
const fails = (text, message) => {
  assert.throws(() => run(`x := time.parse_rfc3339_ns(${JSON.stringify(text)})`, { strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message],
      ['RegoError', 'eval_builtin_error', `time.parse_rfc3339_ns: ${message}`]);
    return true;
  });
  assert.equal(run(`x := time.parse_rfc3339_ns(${JSON.stringify(text)})`), '[]');
};
const cannot = (text, rest, piece) => fails(text,
  `parsing time "${text}" as "2006-01-02T15:04:05Z07:00": cannot parse "${rest}" as "${piece}"`);

test('the epoch, offsets and fractional seconds', () => {
  assert.equal(ns('1970-01-01T00:00:00Z'), '0');
  assert.equal(ns('1970-01-01T00:00:00-00:00'), '0');
  assert.equal(ns('1970-01-01T01:00:00+01:00'), '0');
  assert.equal(ns('1969-12-31T19:00:00-05:00'), '0');
  assert.equal(ns('2017-06-02T19:00:00-07:00'), '1496455200000000000');
  assert.equal(ns('1970-01-01T00:00:00.000000001Z'), '1');
  assert.equal(ns('1970-01-01T00:00:00,5Z'), '500000000');
  assert.equal(ns('1970-01-01T00:00:00.1234567899Z'), '123456789');
  assert.equal(ns('1970-01-01T0:00:00Z'), '0');
  assert.equal(ns('1970-01-01T00:00:00+24:60'), '-90000000000000');
});

test('the int64 nanosecond bounds are inclusive', () => {
  assert.equal(ns('1677-09-21T00:12:43.145224192-00:00'), '-9223372036854775808');
  assert.equal(ns('2262-04-11T23:47:16.854775807-00:00'), '9223372036854775807');
  fails('1677-09-21T00:12:43.145224191-00:00', 'time outside of valid range');
  fails('2262-04-11T23:47:16.854775808-00:00', 'time outside of valid range');
  fails('0001-01-01T00:00:00Z', 'time outside of valid range');
  fails('9999-12-31T23:59:59Z', 'time outside of valid range');
});

test('leap years and the day of the month', () => {
  assert.equal(ns('2000-02-29T12:00:00Z'), '951825600000000000');
  fails('1900-02-29T12:00:00Z', 'parsing time "1900-02-29T12:00:00Z": day out of range');
  fails('2023-04-31T00:00:00Z', 'parsing time "2023-04-31T00:00:00Z": day out of range');
  fails('2023-01-00T00:00:00Z', 'parsing time "2023-01-00T00:00:00Z": day out of range');
});

test('a field out of range fails as it is read', () => {
  fails('2023-13-01T00:00:00Z', 'parsing time "2023-13-01T00:00:00Z": month out of range');
  fails('2023-00-01T00:00:00Z', 'parsing time "2023-00-01T00:00:00Z": month out of range');
  fails('2023-01-01T24:00:00Z', 'parsing time "2023-01-01T24:00:00Z": hour out of range');
  fails('2023-01-01T00:60:00Z', 'parsing time "2023-01-01T00:60:00Z": minute out of range');
  fails('2023-01-01T00:00:60Z', 'parsing time "2023-01-01T00:00:60Z": second out of range');
  fails('2023-01-01T00:00:00+25:00', 'parsing time "2023-01-01T00:00:00+25:00": time zone offset hour out of range');
  fails('2023-01-01T00:00:00+00:61', 'parsing time "2023-01-01T00:00:00+00:61": time zone offset minute out of range');
});

test('text that does not fit the layout', () => {
  cannot('', '', '2006');
  cannot('2023', '', '-');
  cannot('223-01-01T00:00:00Z', '223-01-01T00:00:00Z', '2006');
  cannot('2023/01/01T00:00:00Z', '/01/01T00:00:00Z', '-');
  cannot('2023-1-01T00:00:00Z', '1-01T00:00:00Z', '01');
  cannot('2023-01-01 00:00:00Z', ' 00:00:00Z', 'T');
  cannot('2023-01-01t00:00:00Z', 't00:00:00Z', 'T');
  cannot('2023-01-01T00:00:00z', 'z', 'Z07:00');
  cannot('2023-01-01T00:00:00', '', 'Z07:00');
  cannot('2023-01-01T00:00:00+0000', '+0000', 'Z07:00');
  cannot('2023-01-01T00:00:00.', '.', 'Z07:00');
  fails('2023-01-01T00:00:00Zx', 'parsing time "2023-01-01T00:00:00Zx": extra text: "x"');
});

test('a non-string operand is a builtin error, undefined without strict', () => {
  assert.equal(run('x := time.parse_rfc3339_ns(input.n)', { input: '{"n":1}' }), '[]');
  assert.throws(() => run('x := time.parse_rfc3339_ns(input.n)', { strict: true, input: '{"n":1}' }), (err) => {
    assert.deepEqual([err.name, err.code, err.message],
      ['RegoError', 'eval_type_error', 'time.parse_rfc3339_ns: operand 1 must be string but got number']);
    return true;
  });
});

test('civilOf reads the UTC civil time back', () => {
  assert.deepEqual(civilOf(0n),
    { year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0, nanos: 0, weekday: 4, yday: 1 });
  assert.deepEqual(civilOf(-1n),
    { year: 1969, month: 12, day: 31, hour: 23, minute: 59, second: 59, nanos: 999999999, weekday: 3, yday: 365 });
  assert.deepEqual(civilOf(951825600123456789n),
    { year: 2000, month: 2, day: 29, hour: 12, minute: 0, second: 0, nanos: 123456789, weekday: 2, yday: 60 });
  assert.deepEqual(civilOf(-9223372036854775808n),
    { year: 1677, month: 9, day: 21, hour: 0, minute: 12, second: 43, nanos: 145224192, weekday: 2, yday: 264 });
});
