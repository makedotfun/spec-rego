// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's, compared as whole result JSON.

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

test('bitwise operations over unbounded integers', () => {
  assert.deepEqual(bound('x := bits.and(7, 9)'), [1]);
  assert.deepEqual(bound('x := bits.and(-1, 255)'), [255]);
  assert.deepEqual(bound('x := bits.or(7, 9)'), [15]);
  assert.deepEqual(bound('x := bits.xor(42, 3)'), [41]);
  assert.deepEqual(bound('x := bits.negate(42)'), [-43]);
  assert.deepEqual(bound('x := bits.negate(-1)'), [0]);
  assert.deepEqual(bound('x := bits.lsh(9223372036854775807, 1)'), [18446744073709551614]);
  assert.deepEqual(bound('x := bits.rsh(8, 3)'), [1]);
  assert.deepEqual(bound('x := bits.rsh(-8, 2)'), [-2]);
  assert.deepEqual(bound('x := bits.and(1.0, 3)'), [1]);
  assert.equal(run('x := bits.lsh(1, 100)'),
    '[{"bindings":{"x":1267650600228229401496703205376},"expressions":[{"text":"x := bits.lsh(1, 100)","value":true}]}]');
});

test('floating-point and negative shift operands are type errors', () => {
  error('x := bits.and(input.n, 42)', 'eval_type_error',
    'bits.and: operand 1 must be integer number but got floating-point number');
  error('x := bits.negate(input.n)', 'eval_type_error',
    'bits.negate: operand 1 must be integer number but got floating-point number');
  error('x := bits.lsh(7, input.neg)', 'eval_type_error',
    'bits.lsh: operand 2 must be an unsigned integer number but got a negative integer');
  error('x := bits.and(input.s, 3)', 'eval_type_error', 'bits.and: operand 1 must be integer but got string');
});

test('a shift count keeps only its low 64 bits', () => {
  assert.equal(run('x := bits.lsh(7, 18446744073709551616)'),
    '[{"bindings":{"x":7},"expressions":[{"text":"x := bits.lsh(7, 18446744073709551616)","value":true}]}]');
  assert.equal(run('x := bits.rsh(8, 18446744073709551617)'),
    '[{"bindings":{"x":4},"expressions":[{"text":"x := bits.rsh(8, 18446744073709551617)","value":true}]}]');
  assert.equal(run('x := bits.rsh(-8, 18446744073709551617)'),
    '[{"bindings":{"x":-4},"expressions":[{"text":"x := bits.rsh(-8, 18446744073709551617)","value":true}]}]');
});
