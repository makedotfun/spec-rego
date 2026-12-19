// L039-rounding: abs, ceil, floor, round (DESIGN.md "Leaves"). The operand is read as a 64-bit big.Float
// before any of the four sees it, so exact-decimal expectations are wrong on purpose in two tests below:
// the expected texts are OPA v1.23.0's own answers, taken from the oracle.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, extra = {}) => {
  const rows = JSON.parse(rego({ query, ...extra }));
  return rows.length === 0 ? undefined : rows[0].expressions[0].value;
};

test('the four on ordinary values', () => {
  assert.equal(value('abs(-1.5)'), 1.5);
  assert.equal(value('abs(-0)'), 0);
  assert.equal(value('ceil(1.5)'), 2);
  assert.equal(value('ceil(-1.5)'), -1);
  assert.equal(value('ceil(-0.5)'), 0);
  assert.equal(value('floor(1.5)'), 1);
  assert.equal(value('floor(-1.5)'), -2);
  assert.equal(value('floor(-0.5)'), -1);
  assert.equal(value('round(2.5)'), 3);
  assert.equal(value('round(-2.5)'), -3);
  assert.equal(value('round(-0.5)'), -1);
  assert.equal(value('round(-0.4)'), 0);
});

test('the operand is a 64-bit float before it is an integer', () => {
  // 0.4999... (40 nines) reads as exactly 0.5 at 64 bits, and a half rounds away from zero.
  assert.equal(value('round(0.4999999999999999999999999999999999999999)'), 1);
  // 1 + 1e-20 reads as exactly 1 at 64 bits (half an ulp there is about 5.4e-20), but 1 + 1e-19 does not.
  assert.equal(value('ceil(1.00000000000000000001)'), 1);
  assert.equal(value('ceil(1.0000000000000000001)'), 2);
  assert.equal(value('floor(0.99999999999999999999)'), 1);
  assert.equal(value('floor(0.9999999999999999999)'), 0);
});

test('result texts are the float texts, digit for digit', () => {
  const text = (query) => rego({ query });
  assert.ok(text('abs(1234567890123456789012345678901234567890)').includes('1234567890123456789000000000000000000000'));
  assert.ok(text('round(123456789012345678901234567890.5)').includes('123456789012345678899921813504'));
  assert.ok(text('abs(-2.5e-3)').includes('0.0025'));
});

test('a non-number operand is refused in OPA words, fatal only when strict', () => {
  assert.equal(value('abs(input.x)', { input: '{"x": "a"}' }), undefined);
  assert.throws(
    () => rego({ query: 'abs(input.x)', input: '{"x": "a"}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'abs: operand 1 must be number but got string',
  );
  assert.throws(
    () => rego({ query: 'round(input.x)', input: '{"x": null}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'round: operand 1 must be number but got null',
  );
});
