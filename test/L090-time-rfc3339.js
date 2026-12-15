// L090-time-rfc3339: time.parse_rfc3339_ns and civilOf (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: Go's time.Parse(time.RFC3339Nano, s) plus the int64 nanosecond range check.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { civilOf } from '../src/builtins/time-rfc3339.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const value = (text) => bound(`x := time.parse_rfc3339_ns(${JSON.stringify(text)})`)[0];
const text = (s) => rego({ query: `x := time.parse_rfc3339_ns(${JSON.stringify(s)})` });
const strictError = (s) => {
  try {
    rego({ query: `x := time.parse_rfc3339_ns(${JSON.stringify(s)})`, strict: true });
  } catch (e) {
    return e;
  }
  throw new Error(`no error for ${s}`);
};

test('instants, offsets and fractional seconds', () => {
  assert.equal(value('1970-01-01T00:00:00Z'), 0);
  assert.equal(value('1970-01-01T00:00:00-00:00'), 0);
  assert.equal(value('1970-01-01T01:00:00+01:00'), 0);
  assert.equal(value('1969-12-31T19:00:00-05:00'), 0);
  assert.equal(value('2017-06-02T19:00:00-07:00'), 1496455200000000000);
  assert.equal(value('2000-02-29T00:00:00Z'), 951782400000000000);
  assert.equal(value('1970-01-01T00:00:00.000000001Z'), 1);
  assert.equal(value('1970-01-01T00:00:00.5Z'), 500000000);
  assert.equal(value('1970-01-01T00:00:00.123456789Z'), 123456789);
  // Go truncates a fraction past nine digits rather than rounding it.
  assert.equal(value('1970-01-01T00:00:00.1234567899Z'), 123456789);
  assert.equal(value('1970-01-01T00:00:00.9999999999Z'), 999999999);
});

test('the int64 nanosecond bounds are exact', () => {
  assert.ok(text('1677-09-21T00:12:43.145224192-00:00').includes('-9223372036854775808'));
  assert.ok(text('2262-04-11T23:47:16.854775807-00:00').includes('9223372036854775807'));
  for (const s of ['1677-09-21T00:12:43.145224191Z', '2262-04-11T23:47:16.854775808Z', '0001-01-01T00:00:00Z', '9999-12-31T23:59:59Z']) {
    const e = strictError(s);
    assert.equal(e.code, 'eval_builtin_error', s);
    assert.equal(e.message, 'time.parse_rfc3339_ns: time outside of valid range', s);
  }
});

test("Go's parser is laxer than RFC 3339 in three places", () => {
  assert.equal(value('1970-01-01T1:00:00Z'), 3600000000000); // one-digit hour
  assert.equal(value('1970-01-01T00:00:00,5Z'), 500000000); // comma fraction separator
  assert.equal(value('1970-01-02T00:00:00+24:00'), 0); // offset hour 24
  assert.equal(value('1970-01-01T01:00:00+00:60'), 0); // offset minute 60
});

test('range errors are Go\'s, raised as their field is read', () => {
  const cases = [
    ['1970-13-01T00:00:00Z', 'month'],
    ['1970-00-01T00:00:00Z', 'month'],
    ['1970-01-01T24:00:00Z', 'hour'],
    ['1970-01-01T00:60:00Z', 'minute'],
    ['1970-01-01T00:00:60Z', 'second'],
    ['1970-01-32T00:00:00Z', 'day'],
    ['1970-01-00T00:00:00Z', 'day'],
    ['1900-02-29T00:00:00Z', 'day'],
    ['2023-04-31T00:00:00Z', 'day'],
    ['1970-01-01T00:00:00+25:00', 'time zone offset hour'],
    ['1970-01-01T00:00:00+00:61', 'time zone offset minute'],
    // Both offset fields out of range: the minute's error overwrites the hour's, as in Go.
    ['1970-01-01T00:00:00+25:61', 'time zone offset minute'],
    // A range error beats later bad syntax.
    ['1970-13-99T99:99:99', 'month'],
  ];
  for (const [s, field] of cases) {
    const e = strictError(s);
    assert.equal(e.code, 'eval_builtin_error', s);
    assert.equal(e.message, `time.parse_rfc3339_ns: parsing time "${s}": ${field} out of range`, s);
  }
});

test('syntax errors name the layout element Go stopped at', () => {
  const layout = '2006-01-02T15:04:05.999999999Z07:00';
  const cases = [
    ['', '', '2006'],
    ['197', '197', '2006'],
    ['abcd-01-01T00:00:00Z', 'abcd-01-01T00:00:00Z', '2006'],
    ['10000-01-01T00:00:00Z', '0-01-01T00:00:00Z', '-'],
    ['1970/01/01T00:00:00Z', '/01/01T00:00:00Z', '-'],
    ['1970-1-01T00:00:00Z', '1-01T00:00:00Z', '01'],
    ['1970-01-1T00:00:00Z', '1T00:00:00Z', '02'],
    ['1970-01-01 00:00:00Z', ' 00:00:00Z', 'T'],
    ['1970-01-01t00:00:00Z', 't00:00:00Z', 'T'],
    ['1970-01-01T000:00:00Z', '0:00:00Z', ':'],
    ['1970-01-01T00:0:00Z', '0:00Z', '04'],
    ['1970-01-01T00:00:0Z', '0Z', '05'],
    ['1970-01-01T00:00:00', '', 'Z07:00'],
    ['1970-01-01T00:00:00z', 'z', 'Z07:00'],
    ['1970-01-01T00:00:00+0700', '+0700', 'Z07:00'],
    ['1970-01-01T00:00:00+07:0', '+07:0', 'Z07:00'],
    ['1970-01-01T00:00:00.Z', '.Z', 'Z07:00'],
  ];
  for (const [s, rest, elem] of cases) {
    const e = strictError(s);
    assert.equal(e.code, 'eval_builtin_error', s);
    assert.equal(
      e.message,
      `time.parse_rfc3339_ns: parsing time "${s}" as "${layout}": cannot parse "${rest}" as "${elem}"`,
      s,
    );
  }
});

test('extra text, and non-strict undefined', () => {
  const e = strictError('1970-01-01T00:00:00Zextra');
  assert.equal(e.message, 'time.parse_rfc3339_ns: parsing time "1970-01-01T00:00:00Zextra": extra text: "extra"');
  assert.deepEqual(bound('x := time.parse_rfc3339_ns("nope")'), []);
  assert.deepEqual(bound('x := time.parse_rfc3339_ns("1970-02-30T00:00:00Z")'), []);
});

test('a non-string operand is an eval_type_error', () => {
  assert.throws(
    () => rego({ query: 'x := time.parse_rfc3339_ns(input.x)', input: '{"x": 1}', strict: true }),
    (e) => e.code === 'eval_type_error' && e.message === 'time.parse_rfc3339_ns: operand 1 must be string but got number',
  );
});

test('civilOf is the UTC civil time, weekday Sunday-first and yday one-based', () => {
  assert.deepEqual(civilOf(0n), {
    year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0, nanos: 0, weekday: 4, yday: 1,
  });
  assert.deepEqual(civilOf(-1n), {
    year: 1969, month: 12, day: 31, hour: 23, minute: 59, second: 59, nanos: 999999999, weekday: 3, yday: 365,
  });
  assert.deepEqual(civilOf(-9223372036854775808n), {
    year: 1677, month: 9, day: 21, hour: 0, minute: 12, second: 43, nanos: 145224192, weekday: 2, yday: 264,
  });
  assert.deepEqual(civilOf(9223372036854775807n), {
    year: 2262, month: 4, day: 11, hour: 23, minute: 47, second: 16, nanos: 854775807, weekday: 5, yday: 101,
  });
  const leap = civilOf(1709208000000000000n); // 2024-02-29T12:00:00Z
  assert.deepEqual([leap.year, leap.month, leap.day, leap.hour, leap.weekday, leap.yday], [2024, 2, 29, 12, 4, 60]);
});
