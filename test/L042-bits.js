// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value (numbers exactly as written), or undefined when the query is undefined.
const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
// The error `x := <expr>` raises under strict builtin errors, by code and whole message.
const fails = (expr, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, 'eval_type_error', expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('and, or, xor, negate', () => {
  is('bits.and(7, 9)', '1');
  is('bits.and(50, 0)', '0');
  is('bits.or(7, 9)', '15');
  is('bits.or(50, 0)', '50');
  is('bits.xor(42, 3)', '41');
  is('bits.xor(42, 42)', '0');
  is('bits.negate(42)', '-43');
  is('bits.negate(0)', '-1');
  is('bits.negate(-1)', '0');
  is('bits.negate(-43)', '42');
});

test('negatives are two\'s complement, without a width', () => {
  is('bits.and(-1, 7)', '7');
  is('bits.and(-8, 7)', '0');
  is('bits.or(-8, 7)', '-1');
  is('bits.or(-8, 0)', '-8');
  is('bits.xor(-1, 0)', '-1');
  is('bits.xor(-1, -1)', '0');
  is('bits.and(-9223372036854775808, 9223372036854775807)', '0');
});

test('shifts', () => {
  is('bits.lsh(1, 3)', '8');
  is('bits.lsh(-3, 2)', '-12');
  is('bits.lsh(7, 0)', '7');
  is('bits.lsh(0, 1000)', '0');
  is('bits.rsh(8, 3)', '1');
  is('bits.rsh(-8, 2)', '-2');
  is('bits.rsh(-7, 1)', '-4');
  is('bits.rsh(8, 100)', '0');
  is('bits.rsh(-8, 100)', '-1');
  is('bits.lsh(1, 100)', '1267650600228229401496703205376');
  is('bits.lsh(2147483647, 1)', '4294967294');
  is('bits.lsh(9223372036854775807, 1)', '18446744073709551614');
  is('bits.rsh(18446744073709551614, 1)', '9223372036854775807');
});

test('operands are read as a 64-bit big.Float first (builtins.NumberToInt)', () => {
  is('bits.negate(1.0)', '-2');
  is('bits.and(1e3, 1023)', '1000');
  is('bits.lsh(1, 3.0)', '8');
  is('bits.negate(-0)', '-1');
  is('bits.negate(0.99999999999999999999)', '-2');
  is('bits.or(18446744073709551617, 0)', '18446744073709551616');
  is('bits.and(123456789012345678901234567890, -1)', '123456789012345678899921813504');
});

test('a shift count reaches big.Int as a Go uint: its low 64 bits', () => {
  is('bits.lsh(1, 18446744073709551616)', '1');
  is('bits.rsh(8, 18446744073709551616)', '8');
  is('bits.lsh(1, 18446744073709551619)', '16');
});

test('a fractional operand is a type error, strict; undefined, not strict', () => {
  fails('bits.and(7.2, 42)', 'bits.and: operand 1 must be integer number but got floating-point number');
  fails('bits.and(42, 7.2)', 'bits.and: operand 2 must be integer number but got floating-point number');
  fails('bits.or(7.2, 42)', 'bits.or: operand 1 must be integer number but got floating-point number');
  fails('bits.xor(7.2, 42)', 'bits.xor: operand 1 must be integer number but got floating-point number');
  fails('bits.negate(7.2)', 'bits.negate: operand 1 must be integer number but got floating-point number');
  fails('bits.lsh(7.2, 42)', 'bits.lsh: operand 1 must be integer number but got floating-point number');
  fails('bits.rsh(7.2, 42)', 'bits.rsh: operand 1 must be integer number but got floating-point number');
  fails('bits.lsh(7, 1.5)', 'bits.lsh: operand 2 must be integer number but got floating-point number');
  assert.equal(valueOf('bits.and(7.2, 42)'), undefined);
  assert.equal(valueOf('bits.negate(7.2)'), undefined);
});

test('a non-number operand must be integer', () => {
  fails('bits.and(input, 1)', 'bits.and: operand 1 must be integer but got string', '"1"');
  fails('bits.and(1, input)', 'bits.and: operand 2 must be integer but got boolean', 'true');
  fails('bits.negate(input)', 'bits.negate: operand 1 must be integer but got null', 'null');
  fails('bits.lsh(1, input)', 'bits.lsh: operand 2 must be integer but got array', '[]');
  fails('bits.rsh(input, 1)', 'bits.rsh: operand 1 must be integer but got object', '{}');
  assert.equal(valueOf('bits.and(input, 1)', '"1"'), undefined);
});

test('a negative shift count is unsigned-integer error, after both operands convert', () => {
  fails('bits.lsh(7, -1)', 'bits.lsh: operand 2 must be an unsigned integer number but got a negative integer');
  fails('bits.rsh(7, -1)', 'bits.rsh: operand 2 must be an unsigned integer number but got a negative integer');
  fails('bits.lsh(7, -2.0)', 'bits.lsh: operand 2 must be an unsigned integer number but got a negative integer');
  fails('bits.lsh(7, -1.5)', 'bits.lsh: operand 2 must be integer number but got floating-point number');
  fails('bits.lsh(7.2, -1)', 'bits.lsh: operand 1 must be integer number but got floating-point number');
  assert.equal(valueOf('bits.lsh(7, -1)'), undefined);
});
