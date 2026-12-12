// L038-arith: `+ - * / %` and unary minus, exact over arbitrary-precision
// numbers, set difference, the text of a result. Expected outcomes are
// OPA v1.23.0's, measured with the v1.23.0 binary.
//
// Values are compared as the canonical result text: parsing the result
// through JSON would round long numbers to float64 and hide the very
// digits this leaf is about.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { num } from '../src/core/number.js';
import { add, subtract, multiply, divide } from '../src/builtins/arith.js';

const data = '{"s":"a","n":1}';
const run = (query, strict = false) => rego({ query, data, strict });

// The canonical result text for a query binding a single variable x.
function eq(query, valueText) {
  assert.equal(run(query), '[{"bindings":{"x":' + valueText + '},"expressions":[{"text":' + JSON.stringify(query) + ',"value":true}]}]');
}

function builtinError(query, code, message) {
  assert.throws(() => rego({ query, data, strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('plus: exact over integers of any size', () => {
  eq('x := 1 + 2', '3');
  eq('x := 123456789123456789 + 987654321987654321', '1111111111111111110');
  eq('x := -5 + 5', '0');
  eq('x := 49649733057 + 1', '49649733058');
});

test('plus: a non-integer operand takes the 64-bit float path', () => {
  eq('x := 0.1 + 0.2', '0.3');
  eq('x := 1.1 + 2.2', '3.3000000000000000002');
  eq('x := 1e30 + 0.5', '1000000000000000000000000000000');
  eq('x := 1e30 + 1', '1000000000000000000000000000001');
  eq('x := 1.5e-10 + 2.5e-10', '3.9999999999999999998e-10');
});

test('minus: numbers, then sets', () => {
  eq('x := 10 - 4', '6');
  eq('x := 5 - 5.0', '0');
  eq('x := 0.3 - 0.1 - 0.2', '1.3552527156068805425e-20');
  eq('x := {1, 2, 3} - {2}', '[1,3]');
  eq('x := {1, 2} - {1, 2, 3}', '[]');
  eq('x := {1, 2, 3} - {4}', '[1,2,3]');
});

test('mul: exact over integers, float path otherwise', () => {
  eq('x := 3 * 4', '12');
  eq('x := 123456789123456789 * 987654321987654321', '121932631356500531347203169112635269');
  eq('x := 9007199254740993 * 1.0', '9007199254740993');
  eq('x := 123.456 * 789.012', '97408.265472');
  eq('x := 0.5 * -0.0', '-0');
});

test('div: small exact division stays integer, the rest is a float', () => {
  eq('x := 6 / 2', '3');
  eq('x := 7 / 2', '3.5');
  eq('x := 1 / 3', '0.33333333333333333334');
  eq('x := 1e30 / 3', '333333333333333333340000000000');
  eq('x := 246913578246913578246913578 / 2', '123456789123456789120000000');
  eq('x := 2147483647 / 7', '3.0678337814285714287e+08');
  eq('x := 0 / 5', '0');
  eq('x := 0 / -5', '-0');
  eq('x := 1e308 / 1e-308', '1' + '0'.repeat(616));
});

test('rem: integers only, sign follows the dividend', () => {
  eq('x := 5 % 3', '2');
  eq('x := -5 % 3', '-2');
  eq('x := 5 % -3', '2');
  eq('x := -5 % -3', '-2');
  eq('x := 5.0 % 2.0', '1');
  eq('x := 1e100 % 7', '4');
  eq('x := 10 % 18446744073709551616', '10');
});

test('unary minus', () => {
  eq('x := -5', '-5');
  eq('x := -0.0', '-0.0');
  eq('x := 1 - -1', '2');
  assert.equal(run('y := 3; x := -y'), '[{"bindings":{"x":-3,"y":3},"expressions":[{"text":"y := 3","value":true},{"text":"x := -y","value":true}]}]');
});

test('div and rem errors, strict mode', () => {
  builtinError('x := 1 / 0', 'eval_builtin_error', 'div: divide by zero');
  builtinError('x := 1 / 0.0', 'eval_builtin_error', 'div: divide by zero');
  builtinError('x := 5 % 0', 'eval_builtin_error', 'rem: modulo by zero');
  builtinError('x := 5.5 % 0', 'eval_builtin_error', 'rem: modulo on floating-point number');
  builtinError('x := 5 % 0.5', 'eval_builtin_error', 'rem: modulo on floating-point number');
  builtinError('x := 0 % 0.5', 'eval_builtin_error', 'rem: modulo on floating-point number');
});

test('operand type errors, strict mode (types only known from data)', () => {
  builtinError('x := data.s + 1', 'eval_type_error', 'plus: operand 1 must be number but got string');
  builtinError('x := 1 + data.s', 'eval_type_error', 'plus: operand 2 must be number but got string');
  builtinError('x := data.s - 1', 'eval_type_error', 'minus: operand 1 must be one of {number, set} but got string');
  builtinError('x := data.n - data.s', 'eval_type_error', 'minus: operand 2 must be number but got string');
  builtinError('x := {1, 2} - data.n', 'eval_type_error', 'minus: operand 2 must be set but got number');
  builtinError('x := data.s % 1', 'eval_type_error', 'rem: operand 1 must be number but got string');
  builtinError('x := 1 / data.s', 'eval_type_error', 'div: operand 2 must be number but got string');
});

test('wrong-typed literals are the compile-time check, as in OPA', () => {
  builtinError('x := "a" + 1', 'rego_type_error', 'plus: invalid argument(s)');
  builtinError('x := {1, 2} - "a"', 'rego_type_error', 'minus: invalid argument(s)');
});

test('non-strict mode: a builtin error leaves the query undefined', () => {
  assert.equal(run('x := 1 / 0'), '[]');
  assert.equal(run('x := data.s + 1'), '[]');
  assert.equal(run('x := 5 % 0'), '[]');
});

test('the shared exports add, subtract, multiply, divide', () => {
  assert.equal(add(num('2'), num('3')).text, '5');
  assert.equal(add(num('0.1'), num('0.2')).text, '0.3');
  assert.equal(subtract(num('10'), num('4')).text, '6');
  assert.equal(subtract(num('0.3'), num('0.1')).text, '0.20000000000000000002');
  assert.equal(multiply(num('3'), num('4')).text, '12');
  assert.equal(divide(num('6'), num('2')).text, '3');
  assert.equal(divide(num('1'), num('3')).text, '0.33333333333333333334');
  assert.throws(() => divide(num('1'), num('0')), (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero');
});
