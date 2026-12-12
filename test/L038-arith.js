// L038-arith: `+ - * / %`, unary minus and set difference (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: exact decimal arithmetic, the result's text plain with trailing zeros trimmed, division exact
// when it terminates and the double quotient's text when it does not.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const bound = (query) => JSON.parse(run(query))[0].bindings.x;

function builtinError(query, code, message) {
  assert.throws(() => run(query, { strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('plus, minus and mul are exact, and the text trims trailing zeros', () => {
  assert.equal(bound('x := 0.1 + 0.2'), 0.3);
  assert.equal(run('x := 1.50 + 1.50'), '[{"bindings":{"x":3},"expressions":[{"text":"x := 1.50 + 1.50","value":true}]}]');
  assert.equal(bound('x := 1e3 * 1e3'), 1000000);
  assert.ok(run('x := 123456789123456789 * 987654321987654321').includes('"x":121932631356500531347203169112635269'));
  assert.equal(bound('x := 5 - 8'), -3);
  assert.equal(bound('x := -5'), -5);
  assert.equal(bound('x := 0 - (3 - 5)'), 2);
  assert.equal(bound('x := 2.5 * 4'), 10);
  assert.ok(run('x := 100000000000000000000 + 1').includes('"x":100000000000000000001'));
});

test('div is exact when it terminates, the double text when it does not', () => {
  assert.equal(bound('x := 1 / 4'), 0.25);
  assert.equal(bound('x := 10 / 4'), 2.5);
  assert.equal(bound('x := 1 / 3'), 0.3333333333333333);
  assert.equal(bound('x := 2 / 3'), 0.6666666666666666);
  assert.equal(bound('x := -1 / 3'), -0.3333333333333333);
  builtinError('x := 1 / 0', 'eval_builtin_error', 'div: divide by zero');
  builtinError('x := 1 / 0.0', 'eval_builtin_error', 'div: divide by zero');
});

test('rem is over integers, sign of the dividend', () => {
  assert.equal(bound('x := 7 % 3'), 1);
  assert.equal(bound('x := -7 % 3'), -1);
  assert.equal(bound('x := 7 % -3'), 1);
  assert.equal(bound('x := 6.0 % 4'), 2);
  builtinError('x := 1 % 0', 'eval_builtin_error', 'rem: modulo by zero');
  builtinError('x := 1.5 % 1', 'eval_builtin_error', 'rem: modulo on floating-point number');
  builtinError('x := 1 % 0.5', 'eval_builtin_error', 'rem: modulo on floating-point number');
});

test('minus over sets is set difference; mixing types names operand 2', () => {
  assert.deepEqual(bound('x := {1, 2, 3} - {2}'), [1, 3]);
  assert.deepEqual(bound('x := {1, 2} - {1, 2}'), []);
  assert.deepEqual(bound('x := {1.0, 2} - {1}'), [2]);
  builtinError('x := {1} - 1', 'eval_type_error', 'minus: operand 2 must be set but got number');
  builtinError('x := 1 - {1}', 'eval_type_error', 'minus: operand 2 must be number but got set');
});
