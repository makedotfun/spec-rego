import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';
import { civilOf } from '../src/builtins/time-rfc3339.js';

const parse = (s) => BigInt(builtinOf('time.parse_rfc3339_ns').fn([s]).text);
const limit = 1n << 63n;

test('parse offsets before testing the nanosecond range', () => {
  assert.equal(parse('1677-09-21T00:12:43.145224192Z'), -limit);
  assert.equal(parse('2262-04-12T04:47:16.854775807+05:00'), limit - 1n);
  assert.equal(parse('1969-12-31T19:00:00-05:00'), 0n);
  assert.equal(parse('1970-01-01T07:00:00.000000001+07:00'), 1n);
  for (const input of ['1677-09-21T00:12:43.145224191Z', '2262-04-11T23:47:16.854775808Z']) {
    assert.throws(() => parse(input), /time outside of valid range/);
  }
});

test('Go accepts a single hour digit, a comma, and excess precision', () => {
  assert.equal(parse('1970-01-01T0:00:00,1Z'), 100000000n);
  assert.equal(parse('1969-12-31T23:59:59.9999999999Z'), -1n);
  assert.equal(parse('1970-01-01T00:00:00+24:60'), -90000000000000n);
  assert.equal(parse('2000-02-29T00:00:00Z'), 951782400000000000n);
});

test('civil conversion counts days from one, Sunday from zero', () => {
  assert.deepEqual(civilOf(-1n), {
    year: 1969, month: 12, day: 31, hour: 23, minute: 59, second: 59,
    nanos: 999999999, weekday: 3, yday: 365,
  });
  assert.equal(civilOf(parse('1970-01-04T00:00:00Z')).weekday, 0);
  assert.equal(civilOf(parse('1900-03-01T00:00:00Z')).yday, 60);
  assert.equal(civilOf(parse('2000-03-01T00:00:00Z')).yday, 61);
  assert.equal(civilOf(-limit).nanos, 145224192);
  assert.equal(civilOf(limit - 1n).nanos, 854775807);
});

test('parse errors are precise in strict queries and undefined otherwise', () => {
  const query = 'x = time.parse_rfc3339_ns(input)';
  for (const [bad, description] of [
    ['1900-02-29T00:00:00Z', 'day out of range'],
    ['2024-03-01T00:00:60Z', 'second out of range'],
    ['2024-03-01T00:00:00Z ', 'extra text: " "'],
    ['2024-03-01T00:00:00Z\né', 'extra text: "\\x0a\\xc3\\xa9"'],
    ['2024-03-01T00:00:00+25:61', 'time zone offset minute out of range'],
    ['2024-03-01T00:00:00', 'cannot parse "" as "Z07:00"'],
  ]) {
    const request = { query, input: JSON.stringify(bad) };
    assert.equal(rego(request), '[]');
    assert.throws(() => rego({ ...request, strict: true }),
      (e) => e.code === 'eval_builtin_error' && e.message.endsWith(description));
  }
  assert.throws(() => parse(false), { code: 'eval_type_error' });
});
