// L090-time-rfc3339: time.parse_rfc3339_ns and civilOf. Expected outcomes are OPA v1.23.0's, which reads the
// text with Go's time.Parse over the RFC 3339 layout: fixed-width fields but a one-or-two-digit hour, a
// fractional second after the seconds (either separator, truncated to nanoseconds), a zone of 'Z' or a signed
// HH:MM allowing 24 and 60, Go's ParseError wording for every refusal, and the int64 nanosecond range.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { civilOf } from '../src/builtins/time-rfc3339.js';
import { rego } from '../src/index.js';

const LAYOUT = '2006-01-02T15:04:05Z07:00';
const NAME = 'time.parse_rfc3339_ns';
// The exact nanosecond text, which JSON.parse would round.
const value = (text) => {
  const out = rego({ query: 'x := time.parse_rfc3339_ns(input)', input: JSON.stringify(text), strict: true });
  return out.match(/"x":(-?\d+)/)[1];
};
const fails = (text, message, code = 'eval_builtin_error') => {
  const input = JSON.stringify(text);
  assert.equal(rego({ query: 'x := time.parse_rfc3339_ns(input)', input }), '[]', `${text} loose`);
  assert.throws(
    () => rego({ query: 'x := time.parse_rfc3339_ns(input)', input, strict: true }),
    (err) => {
      assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
      return true;
    },
    text,
  );
};
const cannot = (text, rest, element) =>
  `${NAME}: parsing time "${text}" as "${LAYOUT}": cannot parse "${rest}" as "${element}"`;
const range = (text, field) => `${NAME}: parsing time "${text}": ${field} out of range`;

test('instants in Z and in signed zones, to the nanosecond', () => {
  assert.equal(value('1970-01-01T00:00:00Z'), '0');
  assert.equal(value('1970-01-01T00:00:00.000000001Z'), '1');
  assert.equal(value('1969-12-31T23:59:59.999999999Z'), '-1');
  assert.equal(value('2017-06-02T19:00:00Z'), '1496430000000000000');
  assert.equal(value('2017-06-02T19:00:00-07:00'), '1496455200000000000');
  assert.equal(value('2017-06-02T19:00:00+07:30'), '1496403000000000000');
  assert.equal(value('2017-06-02T19:00:00-00:00'), '1496430000000000000');
  assert.equal(value('2000-02-29T12:00:00+00:00'), '951825600000000000');
  assert.equal(value('1900-03-01T00:00:00Z'), '-2203891200000000000');
  const rows = JSON.parse(rego({ query: 'time.parse_rfc3339_ns("1970-01-01T00:00:00Z", x)' }));
  assert.deepEqual(rows.map((row) => row.bindings), [{ x: 0 }]);
  assert.equal(rego({ query: 'time.parse_rfc3339_ns("1970-01-01T00:00:00Z", 1)' }), '[]');
});

test('the int64 nanosecond range, at and past its ends', () => {
  assert.equal(value('1677-09-21T00:12:43.145224192-00:00'), '-9223372036854775808');
  assert.equal(value('2262-04-11T23:47:16.854775807-00:00'), '9223372036854775807');
  for (const text of [
    '1677-09-21T00:12:43.145224191-00:00',
    '2262-04-11T23:47:16.854775808-00:00',
    '1677-09-21T00:12:43.145224192+00:01',
    '2262-04-11T23:47:16.854775807-00:01',
    '0000-01-01T00:00:00Z',
    '9999-12-31T23:59:59Z',
    '2400-02-29T00:00:00Z',
  ]) fails(text, `${NAME}: time outside of valid range`);
});

test("Go's layout quirks: one-digit hour, comma fraction, zone 24 and 60", () => {
  assert.equal(value('2017-06-02T9:00:00Z'), '1496394000000000000');
  assert.equal(value('2017-06-02T0:00:00Z'), '1496361600000000000');
  assert.equal(value('2017-06-02T19:00:00,5Z'), '1496430000500000000');
  assert.equal(value('2017-06-02T19:00:00.1234567899Z'), '1496430000123456789');
  assert.equal(value('2017-06-02T19:00:00.9999999999Z'), '1496430000999999999');
  assert.equal(value('2017-06-02T19:00:00+24:60'), '1496340000000000000');
  assert.equal(value('2017-06-02T19:00:00-24:60'), '1496520000000000000');
});

test('a field that does not read is cannot-parse, naming the rest', () => {
  fails('', cannot('', '', '2006'));
  fails('x', cannot('x', 'x', '2006'));
  fails('20a7-06-02T19:00:00Z', cannot('20a7-06-02T19:00:00Z', '20a7-06-02T19:00:00Z', '2006'));
  fails('20170-06-02T19:00:00Z', cannot('20170-06-02T19:00:00Z', '0-06-02T19:00:00Z', '-'));
  fails('2017-6-02T19:00:00Z', cannot('2017-6-02T19:00:00Z', '6-02T19:00:00Z', '01'));
  fails('2017-06-2T19:00:00Z', cannot('2017-06-2T19:00:00Z', '2T19:00:00Z', '02'));
  fails('2017-06-02 19:00:00Z', cannot('2017-06-02 19:00:00Z', ' 19:00:00Z', 'T'));
  fails('2017-06-02t19:00:00Z', cannot('2017-06-02t19:00:00Z', 't19:00:00Z', 'T'));
  fails('2017-06-02T005:00:00Z', cannot('2017-06-02T005:00:00Z', '5:00:00Z', ':'));
  fails('2017-06-02T19:0:00Z', cannot('2017-06-02T19:0:00Z', '0:00Z', '04'));
  fails('2017-06-02T19:00:5Z', cannot('2017-06-02T19:00:5Z', '5Z', '05'));
  fails('2017-06-02T19:00:00', cannot('2017-06-02T19:00:00', '', 'Z07:00'));
  fails('2017-06-02T19:00:00z', cannot('2017-06-02T19:00:00z', 'z', 'Z07:00'));
  fails('2017-06-02T19:00:00+0700', cannot('2017-06-02T19:00:00+0700', '+0700', 'Z07:00'));
  fails('2017-06-02T19:00:00.Z', cannot('2017-06-02T19:00:00.Z', '.Z', 'Z07:00'));
  fails('2017-06-02T19:00:00x07:00', cannot('2017-06-02T19:00:00x07:00', 'x07:00', 'Z07:00'));
  fails('2017-06-02T19:00:00+xx:99', cannot('2017-06-02T19:00:00+xx:99', '+xx:99', 'Z07:00'));
});

test('ranges are refused where read, the day only after the whole text', () => {
  fails('2017-00-02T19:00:00Z', range('2017-00-02T19:00:00Z', 'month'));
  fails('2017-13-40T99:99:99Z', range('2017-13-40T99:99:99Z', 'month'));
  fails('2017-06-02T24:00:00Z', range('2017-06-02T24:00:00Z', 'hour'));
  fails('2017-06-02T19:60:00Z', range('2017-06-02T19:60:00Z', 'minute'));
  fails('2017-06-02T19:00:60Z', range('2017-06-02T19:00:60Z', 'second'));
  fails('2017-06-02T19:00:00+25:00', range('2017-06-02T19:00:00+25:00', 'time zone offset hour'));
  fails('2017-06-02T19:00:00+07:61', range('2017-06-02T19:00:00+07:61', 'time zone offset minute'));
  fails('2017-06-02T19:00:00+99:99', range('2017-06-02T19:00:00+99:99', 'time zone offset minute'));
  fails('2017-06-02T19:00:00+99:xx', range('2017-06-02T19:00:00+99:xx', 'time zone offset hour'));
  fails('2017-06-00T19:00:00Z', range('2017-06-00T19:00:00Z', 'day'));
  fails('2017-02-29T19:00:00Z', range('2017-02-29T19:00:00Z', 'day'));
  fails('1900-02-29T19:00:00Z', range('1900-02-29T19:00:00Z', 'day'));
  fails('2017-04-31T19:00:00Z', range('2017-04-31T19:00:00Z', 'day'));
  fails('2017-02-30T19:00:00+99:00', range('2017-02-30T19:00:00+99:00', 'time zone offset hour'));
});

test('a tail is extra text, before the day is checked', () => {
  fails('2017-06-02T19:00:00Zextra', `${NAME}: parsing time "2017-06-02T19:00:00Zextra": extra text: "extra"`);
  fails('2017-06-02T19:00:00+07:000', `${NAME}: parsing time "2017-06-02T19:00:00+07:000": extra text: "0"`);
  fails('2017-02-30T19:00:00Zextra', `${NAME}: parsing time "2017-02-30T19:00:00Zextra": extra text: "extra"`);
});

test("Go's quoting of a refusal: non-ASCII and control bytes as escapes", () => {
  fails('é017-06-02T19:00:00Z',
    `${NAME}: parsing time "\\xc3\\xa9017-06-02T19:00:00Z" as "${LAYOUT}": `
    + 'cannot parse "\\xc3\\xa9017-06-02T19:00:00Z" as "2006"');
  fails('2017-06-02T19:00:00Z\t', `${NAME}: parsing time "2017-06-02T19:00:00Z\\x09": extra text: "\\x09"`);
  fails('2017-06-02T19:00:00Z"\\',
    `${NAME}: parsing time "2017-06-02T19:00:00Z\\"\\\\": extra text: "\\"\\\\"`);
});

test('a non-string operand is a type error naming the type', () => {
  for (const [input, type] of [['42', 'number'], ['true', 'boolean'], ['null', 'null'],
    ['[1]', 'array'], ['{"a":1}', 'object']]) {
    assert.throws(
      () => rego({ query: 'x := time.parse_rfc3339_ns(input)', input, strict: true }),
      (err) => err.code === 'eval_type_error'
        && err.message === `${NAME}: operand 1 must be string but got ${type}`,
      input,
    );
  }
});

test('civilOf is the UTC civil reading, weekday Sunday-first, yday 1-based', () => {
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
  assert.deepEqual(civilOf(951782400000000000n), {
    year: 2000, month: 2, day: 29, hour: 0, minute: 0, second: 0, nanos: 0, weekday: 2, yday: 60,
  });
  assert.deepEqual(civilOf(1496430000500000000n), {
    year: 2017, month: 6, day: 2, hour: 19, minute: 0, second: 0, nanos: 500000000, weekday: 5, yday: 153,
  });
});
