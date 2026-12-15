// L042-bits: bits.and/or/xor/negate/lsh/rsh (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's: Go big.Int two's-complement semantics at unbounded width.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0]?.bindings?.x;
const text = (expr) => rego({ query: `x := ${expr}` });

test('and, or, xor and negate', () => {
  assert.equal(value('bits.and(7, 9)'), 1);
  assert.equal(value('bits.and(50, 0)'), 0);
  assert.equal(value('bits.and(-1, 42)'), 42);
  assert.equal(value('bits.or(7, 9)'), 15);
  assert.equal(value('bits.or(50, 0)'), 50);
  assert.equal(value('bits.or(-8, 7)'), -1);
  assert.equal(value('bits.xor(42, 3)'), 41);
  assert.equal(value('bits.xor(42, 42)'), 0);
  assert.equal(value('bits.xor(-1, 0)'), -1);
  assert.equal(value('bits.negate(42)'), -43);
  assert.equal(value('bits.negate(-1)'), 0);
  assert.equal(value('bits.negate(0)'), -1);
});

test('shifts are arithmetic and never overflow', () => {
  assert.equal(value('bits.lsh(1, 3)'), 8);
  assert.equal(value('bits.lsh(2147483647, 1)'), 4294967294);
  assert.match(text('bits.lsh(9223372036854775807, 1)'), /18446744073709551614/);
  assert.equal(value('bits.lsh(-3, 2)'), -12);
  assert.equal(value('bits.lsh(5, 0)'), 5);
  assert.equal(value('bits.rsh(8, 3)'), 1);
  assert.equal(value('bits.rsh(-8, 2)'), -2);
  assert.equal(value('bits.rsh(-7, 1)'), -4);
  assert.equal(value('bits.rsh(7, 100)'), 0);
  assert.equal(value('bits.rsh(-7, 100)'), -1);
  assert.match(text('bits.lsh(1, 100)'), /1267650600228229401496703205376/);
});

test('integer spellings are integers; big operands stay exact', () => {
  assert.equal(value('bits.and(7.0, 9)'), 1);
  assert.equal(value('bits.or(1e3, 0)'), 1000);
  assert.match(text('bits.xor(18446744073709551616, 1)'), /18446744073709551617/);
  assert.match(text('bits.negate(18446744073709551616)'), /-18446744073709551617/);
});

test('floating-point and negative shift counts are type errors, strict and not', () => {
  const strict = (query) => () => rego({ query, strict: true });
  const cases = [
    ['bits.and(7.2, 42)', 'bits.and: operand 1 must be integer number but got floating-point number'],
    ['bits.or(7, 4.2)', 'bits.or: operand 2 must be integer number but got floating-point number'],
    ['bits.negate(7.2)', 'bits.negate: operand 1 must be integer number but got floating-point number'],
    ['bits.lsh(7, -1)', 'bits.lsh: operand 2 must be an unsigned integer number but got a negative integer'],
    ['bits.rsh(7, -1)', 'bits.rsh: operand 2 must be an unsigned integer number but got a negative integer'],
  ];
  for (const [expr, message] of cases) {
    assert.throws(strict(`x := ${expr}`), (e) => e.code === 'eval_type_error' && e.message === message);
    assert.deepEqual(JSON.parse(rego({ query: `x := ${expr}` })), []);
  }
});
