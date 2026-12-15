// L094-duration: time.parse_duration_ns against OPA v1.23.0. The expectations are OPA's own answers: Go's
// time.ParseDuration for the standard units, OPA's extended d/w/y path for the rest, and Go's / fmt's quoting in the
// error messages letter for letter.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const moduleOf = (expr) => [`package test\np := ${expr}\n`];
const text = (expr, strict = false) => rego({ modules: moduleOf(expr), query: 'data.test.p', strict });
const value = (expr) => JSON.parse(text(expr))[0]?.expressions[0].value;
const raw = (expr) => /"value":(.*)\}\]\}\]$/.exec(text(expr))[1];
const error = (expr) => {
  try {
    text(expr, true);
  } catch (e) {
    return { code: e.code, message: e.message };
  }
  return null;
};

test('standard units: ns, us/µs/μs, ms, s, m, h, signed and fractional', () => {
  assert.equal(value('time.parse_duration_ns("0")'), 0);
  assert.equal(value('time.parse_duration_ns("-0")'), 0);
  assert.equal(value('time.parse_duration_ns("1ns")'), 1);
  assert.equal(value('time.parse_duration_ns("1us")'), 1000);
  assert.equal(value('time.parse_duration_ns("1µs")'), 1000);
  assert.equal(value('time.parse_duration_ns("1μs")'), 1000);
  assert.equal(value('time.parse_duration_ns("1.5ms")'), 1500000);
  assert.equal(value('time.parse_duration_ns("1.5h")'), 5400000000000);
  assert.equal(value('time.parse_duration_ns("1h30m")'), 5400000000000);
  assert.equal(value('time.parse_duration_ns("-1.5h")'), -5400000000000);
  assert.equal(value('time.parse_duration_ns(".5h")'), 1800000000000);
  assert.equal(raw('time.parse_duration_ns("9223372036854775807ns")'), '9223372036854775807');
  assert.equal(raw('time.parse_duration_ns("-9223372036854775808ns")'), '-9223372036854775808');
});

test('extended units d, w and y, alone and mixed', () => {
  assert.equal(value('time.parse_duration_ns("1d")'), 86400000000000);
  assert.equal(value('time.parse_duration_ns("1w")'), 604800000000000);
  assert.equal(value('time.parse_duration_ns("1y")'), 31536000000000000);
  assert.equal(value('time.parse_duration_ns("1d2h")'), 93600000000000);
  assert.equal(value('time.parse_duration_ns("1.5d")'), 129600000000000);
  assert.equal(value('time.parse_duration_ns("+1d")'), 86400000000000);
  assert.equal(value('time.parse_duration_ns("-1d")'), -86400000000000);
  assert.equal(value('time.parse_duration_ns("1y2w3d4h5m6s")'), 33019506000000000);
  assert.equal(value('time.parse_duration_ns("0.5y")'), 15768000000000000);
  assert.equal(value('time.parse_duration_ns("1y1y1y1y")'), 126144000000000000);
  assert.equal(value('time.parse_duration_ns("1d.5h")'), 88200000000000);
  assert.equal(value('time.parse_duration_ns(".5d")'), 43200000000000);
  assert.equal(value('time.parse_duration_ns("1d1µs")'), 86400000001000);
});

test('refusals are undefined not strict, and OPA\'s eval_builtin_error strictly', () => {
  const cases = [
    ['time.parse_duration_ns("")', 'time.parse_duration_ns: time: invalid duration ""'],
    ['time.parse_duration_ns("1")', 'time.parse_duration_ns: time: missing unit in duration "1"'],
    ['time.parse_duration_ns("abc")', 'time.parse_duration_ns: time: invalid duration "abc"'],
    ['time.parse_duration_ns("1e3s")', 'time.parse_duration_ns: time: unknown unit "e" in duration "1e3s"'],
    ['time.parse_duration_ns("1s ")', 'time.parse_duration_ns: time: unknown unit "s " in duration "1s "'],
    ['time.parse_duration_ns("9223372036854775808ns")', 'time.parse_duration_ns: time: invalid duration "9223372036854775808ns"'],
    ['time.parse_duration_ns("100000y")', 'time.parse_duration_ns: time: invalid duration "100000y"'],
    ['time.parse_duration_ns("1d2x")', 'time.parse_duration_ns: time: unknown unit "x" in duration "1d2x"'],
    ['time.parse_duration_ns("1d2h ")', 'time.parse_duration_ns: time: invalid duration "1d2h "'],
    ['time.parse_duration_ns("1d1μs")', 'time.parse_duration_ns: time: invalid duration "1d1μs"'],
  ];
  for (const [expr, message] of cases) {
    assert.deepEqual(error(expr), { code: 'eval_builtin_error', message }, expr);
    assert.equal(text(expr), '[]', expr);
  }
  // time.quote, inside Go's own ParseDuration: control and non-ASCII bytes as \xNN
  assert.deepEqual(error('time.parse_duration_ns("1d\\n")'), {
    code: 'eval_builtin_error', message: 'time.parse_duration_ns: time: invalid duration "1d\\n"',
  });
});

test('an operand that is not a string is an eval_type_error', () => {
  const result = (() => {
    try {
      rego({ modules: ['package test\np := time.parse_duration_ns(input.x)\n'], input: '{"x":3}', query: 'data.test.p', strict: true });
    } catch (e) {
      return { code: e.code, message: e.message };
    }
    return null;
  })();
  assert.deepEqual(result, {
    code: 'eval_type_error', message: 'time.parse_duration_ns: operand 1 must be string but got number',
  });
});
