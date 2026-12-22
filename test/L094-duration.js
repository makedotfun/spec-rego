// L094-duration: time.parse_duration_ns (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego, RegoError } from '../src/index.js';

const parse = (term) => JSON.parse(rego({ query: `time.parse_duration_ns(${term})` }))[0].expressions[0].value;

const fails = (term, code, message) => {
  assert.throws(
    () => rego({ query: `time.parse_duration_ns(${term})`, strict: true }),
    (err) => err instanceof RegoError && err.code === code && err.message === message,
  );
};

test('valid units, signs, and zero', () => {
  assert.equal(parse('"0"'), 0);
  assert.equal(parse('"+0"'), 0);
  assert.equal(parse('"-0"'), 0);
  assert.equal(parse('"1ns"'), 1);
  assert.equal(parse('"1us"'), 1000);
  assert.equal(parse('"1\\u00b5s"'), 1000);
  assert.equal(parse('"1\\u03bcs"'), 1000);
  assert.equal(parse('"1ms"'), 1_000_000);
  assert.equal(parse('"1s"'), 1_000_000_000);
  assert.equal(parse('"1m"'), 60_000_000_000);
  assert.equal(parse('"1h"'), 3_600_000_000_000);
  assert.equal(parse('"+5s"'), 5_000_000_000);
  assert.equal(parse('"-5s"'), -5_000_000_000);
});

test('fractions and compound durations', () => {
  assert.equal(parse('"1.5h"'), 5_400_000_000_000);
  assert.equal(parse('".5s"'), 500_000_000);
  assert.equal(parse('"1.s"'), 1_000_000_000);
  assert.equal(parse('"0.5ns"'), 0);
  assert.equal(parse('"-0.5ns"'), 0);
  assert.equal(parse('"1.9ns"'), 1);
  assert.equal(parse('"1h30m"'), 5_400_000_000_000);
  assert.equal(parse('"-1h30m"'), -5_400_000_000_000);
  assert.equal(parse('"2h45m30s500ms100us50ns"'), 9_930_500_100_050);
});

test('int64 boundaries and overflow', () => {
  // Large 64-bit integers lose precision in JSON.parse, so compare json.marshal text.
  const raw = (term) => JSON.parse(rego({ query: `json.marshal(time.parse_duration_ns(${term}))` }))[0].expressions[0].value;
  assert.equal(raw('"9223372036854775807ns"'), '9223372036854775807');
  assert.equal(raw('"-9223372036854775808ns"'), '-9223372036854775808');

  fails(
    '"9223372036854775808ns"',
    'eval_builtin_error',
    'time.parse_duration_ns: time: invalid duration "9223372036854775808ns"',
  );
  fails(
    '"-9223372036854775809ns"',
    'eval_builtin_error',
    'time.parse_duration_ns: time: invalid duration "-9223372036854775809ns"',
  );
  fails(
    '"2562048h"',
    'eval_builtin_error',
    'time.parse_duration_ns: time: invalid duration "2562048h"',
  );
});

test('invalid, missing unit, and unknown unit errors', () => {
  fails('""', 'eval_builtin_error', 'time.parse_duration_ns: time: invalid duration ""');
  fails('"-"', 'eval_builtin_error', 'time.parse_duration_ns: time: invalid duration "-"');
  fails('"s"', 'eval_builtin_error', 'time.parse_duration_ns: time: invalid duration "s"');
  fails('".s"', 'eval_builtin_error', 'time.parse_duration_ns: time: invalid duration ".s"');
  fails('"1"', 'eval_builtin_error', 'time.parse_duration_ns: time: missing unit in duration "1"');
  fails('"1.5.2s"', 'eval_builtin_error', 'time.parse_duration_ns: time: missing unit in duration "1.5.2s"');
  fails('"1d"', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit "d" in duration "1d"');
  fails('"1 s"', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit " s" in duration "1 s"');
  fails('"1s "', 'eval_builtin_error', 'time.parse_duration_ns: time: unknown unit "s " in duration "1s "');
});

test('non-string operand', () => {
  assert.throws(
    () => rego({ query: 'time.parse_duration_ns(input.x)', input: '{"x": 123}', strict: true }),
    (err) =>
      err instanceof RegoError &&
      err.code === 'eval_type_error' &&
      err.message === 'time.parse_duration_ns: operand 1 must be string but got number',
  );
});
