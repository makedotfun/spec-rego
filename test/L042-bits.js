// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's: arbitrary-precision two's-complement arithmetic over integer operands in any
// spelling, a right shift that keeps a negative number's sign, and a shift count that must be a non-negative
// integer as IntOperand reads one. A wrong operand is an eval_type_error that strict mode raises and non-strict
// mode leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('and, or, xor and negate', () => {
  assert.deepEqual(bound('x := bits.and(7, 9)'), [1]);
  assert.deepEqual(bound('x := bits.and(50, 0)'), [0]);
  assert.deepEqual(bound('x := bits.or(7, 9)'), [15]);
  assert.deepEqual(bound('x := bits.xor(42, 3)'), [41]);
  assert.deepEqual(bound('x := bits.xor(42, 42)'), [0]);
  assert.deepEqual(bound('x := bits.negate(42)'), [-43]);
  assert.deepEqual(bound('x := bits.negate(-1)'), [0]);
  assert.deepEqual(bound('bits.and(7, 9, x)'), [1]);
});

test('negative operands are sign-extended without limit', () => {
  assert.deepEqual(bound('x := bits.and(-1, 255)'), [255]);
  assert.deepEqual(bound('x := bits.or(-8, 7)'), [-1]);
  assert.deepEqual(bound('x := bits.xor(-1, 0)'), [-1]);
  assert.deepEqual(bound('x := bits.and(7.0, 1e1)'), [2]);
});

test('shifts are exact past 64 bits and keep the sign on the right', () => {
  assert.deepEqual(bound('x := bits.lsh(1, 3)'), [8]);
  assert.deepEqual(bound('x := bits.rsh(8, 3)'), [1]);
  assert.deepEqual(bound('x := bits.rsh(-8, 2)'), [-2]);
  assert.deepEqual(bound('x := bits.rsh(-1, 100)'), [-1]);
  assert.deepEqual(bound('x := bits.rsh(7, 100)'), [0]);
  assert.deepEqual(bound('x := bits.lsh(0, 100)'), [0]);
  assert.ok(rego({ query: 'x := bits.lsh(9223372036854775807, 1)' }).includes('"x":18446744073709551614'));
  assert.ok(rego({ query: 'x := bits.lsh(1, 100)' }).includes('"x":1267650600228229401496703205376'));
});

test('a bad operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := bits.and(input.f, 42)', 'bits.and: operand 1 must be integer number but got floating-point number'],
    ['x := bits.or(7, input.s)', 'bits.or: operand 2 must be number but got string'],
    ['x := bits.negate(input.f)', 'bits.negate: operand 1 must be integer number but got floating-point number'],
    ['x := bits.lsh(7, -1)', 'bits.lsh: operand 2 must be an unsigned integer number but got a negative integer'],
    ['x := bits.rsh(7, input.f)', 'bits.rsh: operand 2 must be integer number but got floating-point number'],
  ];
  for (const [query, message] of cases) {
    const input = '{"f":7.2,"s":"hi"}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});

test('an astronomical left shift is a builtin error, not a crash', () => {
  const query = 'x := bits.lsh(input.a, input.b)';
  const input = '{"a":1,"b":9223372036854775807}';
  assert.deepEqual(bound(query, { input }), []);
  assert.throws(() => rego({ query, input, strict: true }), {
    name: 'RegoError',
    code: 'eval_builtin_error',
    message: 'bits.lsh: shift count too large',
  });
  assert.deepEqual(bound('x := bits.lsh(0, 9223372036854775807)'), [0]);
});
