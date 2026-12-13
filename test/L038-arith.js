// L038-arith: arithmetic exact on integers, Go big.Float (64-bit mantissa) otherwise, set difference,
// and the operand and builtin errors. Expected texts are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, value, extra = {}) => assert.equal(
  rego({ query, ...extra }),
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(query)},"value":true}]}]`,
);
const fails = (query, code, message, extra = {}) => assert.throws(
  () => rego({ query, strict: true, ...extra }),
  (err) => err.code === code && err.message === message,
);

test('integers are exact in any spelling, however large', () => {
  bound('x := 123456789123456789 + 1', '123456789123456790');
  bound('x := 1e30 + 1.0', '1000000000000000000000000000001');
  bound('x := 100000000000000000000 * 100000000000000000000',
    '10000000000000000000000000000000000000000');
  bound('x := 5 - 8', '-3');
  bound('x := -5 % 3', '-2');
  bound('x := 5 % -3', '2');
  bound('x := 10 % 18446744073709551616', '10');
});

test('non-integers and division go through a 64-bit mantissa', () => {
  bound('x := 1 / 3', '0.33333333333333333334');
  bound('x := 2 / 3', '0.6666666666666666667');
  bound('x := 0.1 + 0.2', '0.3');
  bound('x := 123456789.123456789 + 0', '1.23456789123456789e+08');
  bound('x := 1e30 / 10', '100000000000000000010000000000');
  bound('x := 1000000 / 3', '333333.33333333333334');
  bound('x := 10000000 / 3', '3.3333333333333333333e+06');
  bound('x := 1e-7 + 0', '1e-07');
  bound('x := 0.0001 + 0', '0.0001');
  bound('x := 6 / 3', '2');
  bound('x := 0 / -5', '-0');
  bound('x := 1.5 + 1.5', '3');
  bound('x := 18446744073709551616 / 0.25', '73786976294838206460');
  bound('x := 0.2 * 18446744073709551617', '3.6893488147419103232e+18');
});

test('set difference, the output argument and unary minus', () => {
  bound('x := {1, 2, 3} - {2}', '[1,3]');
  bound('x := {1.0, 2} - {1}', '[2]');
  assert.equal(
    rego({ query: 'plus(1, 2, x)' }),
    '[{"bindings":{"x":3},"expressions":[{"text":"plus(1, 2, x)","value":true}]}]',
  );
  bound('x := -input.a', '-5', { input: '{"a":5}' });
});

test('errors: divide and modulo by zero, modulo on a float, operand types', () => {
  fails('x := 1 / 0', 'eval_builtin_error', 'div: divide by zero');
  fails('x := 1 / 0.0', 'eval_builtin_error', 'div: divide by zero');
  fails('x := 1 % 0', 'eval_builtin_error', 'rem: modulo by zero');
  fails('x := 5.5 % 2', 'eval_builtin_error', 'rem: modulo on floating-point number');
  fails('x := input.a + input.b', 'eval_type_error',
    'plus: operand 1 must be number but got string', { input: '{"a":"s","b":1}' });
  fails('x := input.a - input.b', 'eval_type_error',
    'minus: operand 1 must be one of {number, set} but got object', { input: '{"a":{},"b":[]}' });
  fails('x := {1} - input.b', 'eval_type_error',
    'minus: operand 2 must be set but got number', { input: '{"b":1}' });
  assert.equal(rego({ query: 'x := 1 / 0' }), '[]');
});
