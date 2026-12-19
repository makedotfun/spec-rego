// L040-numbers-range: numbers.range, numbers.range_step (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's: the range is inclusive in either direction, the step is a positive magnitude, operands are
// exact big integers in any integer spelling, and a wrong operand errors strictly and is undefined otherwise.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('numbers.range is inclusive, ascending or descending', () => {
  assert.deepEqual(bound('x := numbers.range(0, 0)'), [[0]]);
  assert.deepEqual(bound('x := numbers.range(-2, 3)'), [[-2, -1, 0, 1, 2, 3]]);
  assert.deepEqual(bound('x := numbers.range(2, -3)'), [[2, 1, 0, -1, -2, -3]]);
  assert.deepEqual(bound('x := numbers.range(5, 2)'), [[5, 4, 3, 2]]);
  assert.deepEqual(bound('numbers.range(1, 3, x)'), [[1, 2, 3]]);
});

test('numbers.range_step steps by a magnitude and stops short of the stop', () => {
  assert.deepEqual(bound('x := numbers.range_step(0, 10, 2)'), [[0, 2, 4, 6, 8, 10]]);
  assert.deepEqual(bound('x := numbers.range_step(0, -10, 2)'), [[0, -2, -4, -6, -8, -10]]);
  assert.deepEqual(bound('x := numbers.range_step(10, 3, 2)'), [[10, 8, 6, 4]]);
  assert.deepEqual(bound('x := numbers.range_step(2, 5, 2)'), [[2, 4]]);
  assert.deepEqual(bound('x := numbers.range_step(2, 2, 2)'), [[2]]);
  assert.deepEqual(bound('x := numbers.range_step(1024, 4096, 1024)'), [[1024, 2048, 3072, 4096]]);
});

test('operands are exact big integers in any integer spelling', () => {
  const big = 'x := numbers.range(49649733057, 49649733060)';
  assert.ok(rego({ query: big }).includes('[49649733057,49649733058,49649733059,49649733060]'));
  assert.deepEqual(bound('x := numbers.range_step(0, 10, 99999999999999999999)'), [[0]]);
  assert.deepEqual(bound('x := numbers.range(1e2, 102)'), [[100, 101, 102]]);
  assert.deepEqual(bound('x := numbers.range(2.0, 4.00)'), [[2, 3, 4]]);
  assert.deepEqual(bound('x := numbers.range(-0, 1)'), [[0, 1]]);
});

test('a non-positive step is an eval_builtin_error', () => {
  for (const step of ['0', '-2']) {
    const query = `x := numbers.range_step(0, 10, ${step})`;
    assert.deepEqual(bound(query), []);
    assert.throws(() => rego({ query, strict: true }), {
      name: 'RegoError',
      code: 'eval_builtin_error',
      message: 'numbers.range_step: step must be a positive integer',
    });
  }
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := numbers.range(3.14, 4)', {}, 'numbers.range: operand 1 must be integer number but got floating-point number'],
    ['x := numbers.range(3, 3.14)', {}, 'numbers.range: operand 2 must be integer number but got floating-point number'],
    ['x := numbers.range_step(0, 10, 1.5)', {}, 'numbers.range_step: operand 3 must be integer number but got floating-point number'],
    ['x := numbers.range(input.v, 4)', { input: '{"v":"hi"}' }, 'numbers.range: operand 1 must be number but got string'],
    ['x := numbers.range_step(0, 10, input.v)', { input: '{"v":true}' }, 'numbers.range_step: operand 3 must be number but got boolean'],
  ];
  for (const [query, opts, message] of cases) {
    assert.deepEqual(bound(query, opts), []);
    assert.throws(() => rego({ query, ...opts, strict: true }), { name: 'RegoError', code: 'eval_type_error', message });
  }
});
