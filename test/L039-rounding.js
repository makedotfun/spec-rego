// L039-rounding: abs, ceil, floor, round (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's, compared as whole result JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"s":"a","n":7.2,"neg":-1,"arr":[1,2,3],"obj":{"a":1}}';
const run = (query) => rego({ query, input, strict: true });
const bound = (query) => JSON.parse(run(query)).map((row) => row.bindings?.x);
function error(query, code, message) {
  assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  }, query);
}

test('abs, ceil, floor and round over signs and fractions', () => {
  assert.deepEqual(bound('x := abs(-10)'), [10]);
  assert.deepEqual(bound('x := abs(1.5)'), [1.5]);
  assert.deepEqual(bound('x := abs(-0)'), [0]);
  assert.deepEqual(bound('x := ceil(1.01)'), [2]);
  assert.deepEqual(bound('x := ceil(-1.99999)'), [-1]);
  assert.deepEqual(bound('x := ceil(1)'), [1]);
  assert.deepEqual(bound('x := floor(99.99999)'), [99]);
  assert.deepEqual(bound('x := floor(-1.001)'), [-2]);
  assert.deepEqual(bound('x := floor(-0.5)'), [-1]);
  assert.deepEqual(bound('x := round(1.5)'), [2]);
  assert.deepEqual(bound('x := round(-1.5)'), [-2]);
  assert.deepEqual(bound('x := round(2.4)'), [2]);
  assert.deepEqual(bound('x := round(-2.6)'), [-3]);
  assert.equal(run('x := abs(-1.50)'),
    '[{"bindings":{"x":1.5},"expressions":[{"text":"x := abs(-1.50)","value":true}]}]');
});

test('a wrong operand type is the builtin type error', () => {
  error('x := ceil(input.s)', 'eval_type_error', 'ceil: operand 1 must be number but got string');
  error('x := abs(input.arr)', 'eval_type_error', 'abs: operand 1 must be number but got array');
});

test('round adds a half in float arithmetic before truncating', () => {
  assert.equal(run('x := round(0.49999999999999999997)'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := round(0.49999999999999999997)","value":true}]}]');
  assert.equal(run('x := round(-0.49999999999999999997)'),
    '[{"bindings":{"x":-1},"expressions":[{"text":"x := round(-0.49999999999999999997)","value":true}]}]');
  assert.equal(run('x := round(9223372036854775809)'),
    '[{"bindings":{"x":9223372036854775810},"expressions":[{"text":"x := round(9223372036854775809)","value":true}]}]');
  assert.equal(run('x := ceil(1e30)'),
    '[{"bindings":{"x":1000000000000000000024696061952},"expressions":[{"text":"x := ceil(1e30)","value":true}]}]');
  assert.equal(run('x := abs(1e30)'),
    '[{"bindings":{"x":1000000000000000000000000000000},"expressions":[{"text":"x := abs(1e30)","value":true}]}]');
});
