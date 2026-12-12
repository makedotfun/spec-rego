// L038-arith: Arithmetic (DESIGN.md "Leaves"). Exact over arbitrary-precision numbers, set difference, and the
// text of a computed result, as OPA's topdown/arithmetic.go over math/big answers.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, extra = {}) => rego({
  modules: [`package test\np := x if { x := ${expr} }`],
  query: 'x := data.test.p',
  ...extra,
});
const bound = (value) => `[{"bindings":{"x":${value}},"expressions":[{"text":"x := data.test.p","value":true}]}]`;

test('plus, minus and mul are exact on whole numbers, however large', () => {
  assert.equal(run('1 + 2'), bound('3'));
  assert.equal(run('12345678901234567890 + 98765432109876543210'), bound('111111111011111111100'));
  assert.equal(run('12345678901234567890 * 98765432109876543210'), bound('1219326311370217952237463801111263526900'));
  assert.equal(run('9007199254740993 + 1'), bound('9007199254740994'));
  assert.equal(run('5 - 8'), bound('-3'));
  assert.equal(run('-5'), bound('-5'));
});

test('float results use Go big.Float text, not a double', () => {
  assert.equal(run('1.5 + 2.25'), bound('3.75'));
  assert.equal(run('0.1 + 0.2'), bound('0.3'));
  assert.equal(run('1 / 3'), bound('0.33333333333333333334'));
  assert.equal(run('10 / 4'), bound('2.5'));
  assert.equal(run('10 / 5'), bound('2'));
  assert.equal(run('2.5 * 4'), bound('10'));
  assert.equal(run('1e100 + 1'), bound('10000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001'));
});

test('div is exact only where the divisor divides the dividend', () => {
  assert.equal(run('9 / 3'), bound('3'));
  assert.equal(run('10 / 0'), '[]');
  assert.throws(() => run('10 / 0', { strict: true }), (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero');
  assert.throws(() => run('10 / 0.0', { strict: true }), (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero');
});

test('rem is whole operands only, with OPA sign and errors', () => {
  assert.equal(run('5 % 3'), bound('2'));
  assert.equal(run('5 % -3'), bound('2'));
  assert.equal(run('-5 % 3'), bound('-2'));
  assert.throws(() => run('5 % 0', { strict: true }), (err) => err.code === 'eval_builtin_error' && err.message === 'rem: modulo by zero');
  assert.throws(() => run('5.5 % 2', { strict: true }), (err) => err.code === 'eval_builtin_error' && err.message === 'rem: modulo on floating-point number');
});

test('minus of two sets is their difference, and type errors name the operand', () => {
  assert.equal(run('{1, 2, 3} - {2}'), bound('[1,3]'));
  assert.equal(run('{1, 2} - {3, 4}'), bound('[1,2]'));
  assert.throws(() => run('1 - {2}', { strict: true }), (err) => err.code === 'eval_type_error' && err.message === 'minus: operand 2 must be number but got set');
  assert.throws(() => run('{1} - 2', { strict: true }), (err) => err.code === 'eval_type_error' && err.message === 'minus: operand 2 must be set but got number');
  assert.throws(() => run('"a" + 1', { strict: true }), (err) => err.message
    === 'plus: invalid argument(s)\nhave: (string, number, ???)\nwant: (x: number, y: number, z: number)');
});
