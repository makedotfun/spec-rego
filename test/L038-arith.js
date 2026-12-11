// L038-arith: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference,
// the text of a result (DESIGN.md "Builtins"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, extra = {}) => {
  const rows = JSON.parse(rego({ query: `x := ${query}`, ...extra }));
  return rows.length === 0 ? undefined : rows[0].bindings.x;
};
const strictError = (query, extra = {}) => {
  try {
    rego({ query: `x := ${query}`, strict: true, ...extra });
  } catch (err) {
    return [err.name, err.code, err.message];
  }
  return null;
};

test('integer arithmetic is exact at any precision', () => {
  assert.equal(value('49649733057 + 1'), 49649733058);
  assert.equal(value('9007199254740993 + 1'), 9007199254740994);
  assert.ok(rego({ query: 'x := 123456789012345678901234567890 * 10' }).includes('"x":1234567890123456789012345678900}'));
  assert.equal(value('10000000000000000000000000000000000000000000000001 - 1'), 1e49);
  assert.equal(value('-7 + 3'), -4);
  assert.equal(value('-5 * 2'), -10);
  assert.equal(value('-input.x', { input: '{"x":1.5}' }), -1.5);
  assert.ok(rego({ query: 'x := -input.x', input: '{"x":9007199254740993}' }).includes('"x":-9007199254740993}'));
});

const text = (query, extra = {}) => rego({ query: `x := ${query}`, ...extra });

test('non-integer arithmetic computes in 64-bit binary float, OPA text', () => {
  assert.ok(text('0.1 + 0.2').includes('"x":0.3}'));
  assert.ok(text('1.1 * 3').includes('"x":3.3000000000000000002}'));
  assert.equal(value('2.5 - 2.5'), 0);
  assert.equal(value('1e21 + 1'), 1e21);
  assert.ok(text('9007199254740993 + 0.5').includes('"x":9.0071992547409935e+15}'));
});

test('division always computes in 64-bit float, shortest round-trip text', () => {
  assert.ok(text('1 / 3').includes('"x":0.33333333333333333334}'));
  assert.ok(text('22 / 7').includes('"x":3.1428571428571428572}'));
  assert.equal(value('10 / 4'), 2.5);
  assert.equal(value('1 / 1e21'), 1e-21);
  const big = text('-1e400 / 7');
  assert.ok(big.startsWith('[{"bindings":{"x":-142857142857142857145'));
  assert.ok(/0{379}\}/.test(big));
});

test('remainder is the truncated bigint remainder', () => {
  assert.equal(value('7 % 4'), 3);
  assert.equal(value('-7 % 3'), -1);
  assert.equal(value('7 % -3'), 1);
  assert.equal(value('-7 % -3'), -1);
  assert.equal(value('123456789012345678901234567890 % 97'), 52);
});

test('minus on two sets is set difference by value', () => {
  assert.deepEqual(value('{1, 2, 3} - {2}'), [1, 3]);
  assert.deepEqual(value('{1.0, 2} - {1}'), [2]);
  assert.deepEqual(value('{"a", "b"} - {"b"}'), ['a']);
  assert.deepEqual(value('{[1, 2], [3]} - {[1, 2]}'), [[3]]);
  assert.deepEqual(value('{1} - {1}'), []);
});

test("OPA's builtin errors", () => {
  assert.deepEqual(strictError('1 / 0'), ['RegoError', 'eval_builtin_error', 'div: divide by zero']);
  assert.deepEqual(strictError('1 / 0.0'), ['RegoError', 'eval_builtin_error', 'div: divide by zero']);
  assert.deepEqual(strictError('7 % 0'), ['RegoError', 'eval_builtin_error', 'rem: modulo by zero']);
  assert.deepEqual(
    strictError('1.1 % 1'),
    ['RegoError', 'eval_builtin_error', 'rem: modulo on floating-point number'],
  );
  assert.equal(value('1 / 0'), undefined);
  assert.equal(value('7 % 0'), undefined);
});

test("OPA's operand type errors", () => {
  assert.deepEqual(
    strictError('{1} - 1'),
    ['RegoError', 'eval_type_error', 'minus: operand 2 must be set but got number'],
  );
  assert.deepEqual(
    strictError('1 - {1}'),
    ['RegoError', 'eval_type_error', 'minus: operand 2 must be number but got set'],
  );
  assert.deepEqual(
    strictError('input.x + 1', { input: '{"x":"a"}' }),
    ['RegoError', 'eval_type_error', 'plus: operand 1 must be number but got string'],
  );
  assert.deepEqual(
    strictError('1 * input.x', { input: '{"x":[1]}' }),
    ['RegoError', 'eval_type_error', 'mul: operand 2 must be number but got array'],
  );
  assert.deepEqual(
    strictError('input.x % 2', { input: '{"x":true}' }),
    ['RegoError', 'eval_type_error', 'rem: operand 1 must be number but got boolean'],
  );
  assert.equal(value('input.x + 1', { input: '{"x":"a"}' }), undefined);
});
