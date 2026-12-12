// L038-arith: exact arithmetic, division and remainder errors, set difference.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ modules: [], query, ...extra });
const text = (query, extra) => run(query, extra).match(/"x":([^,}]+)/)[1];

test('addition, subtraction and multiplication are exact', () => {
  assert.equal(text('x := 0.1 + 0.2'), '0.3');
  assert.equal(text('x := 1e20 + 1'), '100000000000000000001');
  assert.equal(text('x := 49649733057 + 1'), '49649733058');
  assert.equal(text('x := 1.0 + 1'), '2');
  assert.equal(text('x := 2.50 * 2'), '5');
  assert.equal(text('x := 5 - 8'), '-3');
  assert.equal(text('x := -input.a', { input: '{"a":3}' }), '-3');
});

test('division is exact when it terminates, float64 otherwise', () => {
  assert.equal(text('x := 10 / 4'), '2.5');
  assert.equal(text('x := 1 / 3'), '0.3333333333333333');
  assert.equal(text('x := 1e109 / 1e100'), '1000000000');
  assert.throws(() => run('x := 1 / 0', { strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero');
  assert.equal(run('x := 1 / 0'), '[]');
});

test('remainder is integer remainder with the dividend sign', () => {
  assert.equal(text('x := 7 % 4'), '3');
  assert.equal(text('x := -7 % 4'), '-3');
  assert.throws(() => run('x := 7 % 0', { strict: true }),
    (err) => err.message === 'rem: modulo by zero');
  assert.throws(() => run('x := 1.1 % 1', { strict: true }),
    (err) => err.message === 'rem: modulo on floating-point number');
});

test('minus over sets is set difference, kinds must match', () => {
  assert.equal(run('x := {1, 2, 3, 4} - {1, 3}').includes('"x":[2,4]'), true);
  assert.throws(() => run('x := {1} - 1', { strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'minus: operand 2 must be set but got number');
  assert.throws(() => run('x := 1 - {1}', { strict: true }),
    (err) => err.message === 'minus: operand 2 must be number but got set');
  assert.throws(() => run('x := input + 1', { input: '"s"', strict: true }),
    (err) => err.message === 'plus: operand 1 must be number but got string');
});
