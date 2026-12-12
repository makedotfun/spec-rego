import assert from 'node:assert/strict';
import { test } from 'node:test';

import { add, divide, multiply, subtract } from '../src/builtins/arith.js';
import { num } from '../src/core/number.js';
import { builtinOf } from '../src/core/registry.js';
import { setOf } from '../src/core/value.js';

const text = (v) => v.text;
const call = (name, a, b) => builtinOf(name).fn([a, b]);

test('integer arithmetic is exact at arbitrary precision', () => {
  assert.equal(text(add(num('49649733057'), num('1'))), '49649733058');
  assert.equal(
    text(multiply(num('123456789123456789'), num('987654321987654321'))),
    '121932631356500531347203169112635269',
  );
  assert.equal(text(subtract(num('1e3'), num('2.0'))), '998');
  assert.equal(text(add(num('-0'), num('-0'))), '0');
});

test('non-integer arithmetic uses 64-bit big.Float rounding and text', () => {
  assert.equal(text(add(num('0.1'), num('0.2'))), '0.3');
  assert.equal(text(subtract(num('0.3'), num('0.1'))), '0.20000000000000000002');
  assert.equal(text(multiply(num('1.1'), num('2.2'))), '2.42');
  assert.equal(text(multiply(num('999999'), num('0.1'))), '99999.9');
  assert.equal(text(multiply(num('1'), num('0.00001'))), '1e-05');
  assert.equal(text(add(num('123456789.123456789'), num('1'))), '1.23456790123456789e+08');
  assert.equal(text(multiply(num('1234567'), num('0.1'))), '123456.7');
  assert.equal(text(add(num('-0.0'), num('-0.0'))), '0');
  assert.equal(text(multiply(num('-0'), num('1.5'))), '-0');
  assert.equal(text(add(num('-0.0'), num('0.0'))), '0');
});

test('division: int32 window, float path, zero divisor', () => {
  assert.equal(text(divide(num('6'), num('3'))), '2');
  assert.equal(text(divide(num('5'), num('2'))), '2.5');
  assert.equal(text(divide(num('1'), num('3'))), '0.33333333333333333334');
  assert.equal(text(divide(num('2'), num('3'))), '0.6666666666666666667');
  assert.equal(text(divide(num('10'), num('3'))), '3.3333333333333333333');
  assert.equal(text(divide(num('1e30'), num('3'))), '333333333333333333340000000000');
  assert.equal(text(divide(num('1'), num('7'))), '0.14285714285714285714');
  assert.equal(text(divide(num('0'), num('5'))), '0');
  assert.equal(text(divide(num('-0'), num('5'))), '-0');
  assert.throws(() => divide(num('1'), num('0')), /div: divide by zero/);
  assert.throws(() => divide(num('1'), num('0.0')), /div: divide by zero/);
  assert.throws(() => divide(num('1.5'), num('0e5')), /div: divide by zero/);
});

test('remainder: truncated, integer operands only', () => {
  assert.equal(text(call('rem', num('7'), num('4'))), '3');
  assert.equal(text(call('rem', num('-7'), num('4'))), '-3');
  assert.equal(text(call('rem', num('7'), num('-4'))), '3');
  assert.throws(() => call('rem', num('7'), num('0')), /rem: modulo by zero/);
  assert.throws(() => call('rem', num('7'), num('0.0')), /rem: modulo by zero/);
  assert.throws(
    () => call('rem', num('1.1'), num('1')),
    /rem: modulo on floating-point number/,
  );
  assert.throws(
    () => call('rem', num('1.1'), num('0')),
    /rem: modulo on floating-point number/,
  );
});

test('minus is set difference for sets', () => {
  const diff = call(
    'minus',
    setOf([num('1'), num('2'), num('3'), num('4')]),
    setOf([num('1'), num('3')]),
  );
  assert.deepEqual(diff.values().map(text), ['2', '4']);
  assert.throws(
    () => call('minus', setOf([num('1')]), num('1')),
    /minus: operand 2 must be set but got number/,
  );
  assert.throws(
    () => call('minus', num('1'), setOf([num('1')])),
    /minus: operand 2 must be number but got set/,
  );
  assert.throws(
    () => call('minus', 'x', num('1')),
    /minus: operand 1 must be one of \{number, set\} but got string/,
  );
});

test('operand type errors name the operand', () => {
  assert.throws(
    () => call('plus', num('1'), 'x'),
    /plus: operand 2 must be number but got string/,
  );
  assert.throws(
    () => call('mul', true, num('1')),
    /mul: operand 1 must be number but got boolean/,
  );
  assert.throws(
    () => call('div', num('1'), setOf([])),
    /div: operand 2 must be number but got set/,
  );
});
