// L039-rounding: abs, ceil, floor, round (DESIGN.md "Leaves"). The int32 window stays exact, everything
// else goes through a 64-bit big.Float as OPA's topdown/arithmetic.go does.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ modules: [], query: `x := ${expr}` }))[0].bindings.x;

test('abs, ceil, floor and round on ordinary numbers', () => {
  assert.equal(value('abs(-10)'), 10);
  assert.equal(value('abs(-1.5)'), 1.5);
  assert.equal(value('abs(0)'), 0);
  assert.equal(value('ceil(1.01)'), 2);
  assert.equal(value('ceil(-1.99999)'), -1);
  assert.equal(value('ceil(1)'), 1);
  assert.equal(value('floor(1.99)'), 1);
  assert.equal(value('floor(-1.001)'), -2);
  assert.equal(value('round(0.5)'), 1);
  assert.equal(value('round(-0.5)'), -1);
  assert.equal(value('round(2.5)'), 3);
  assert.equal(value('round(-2.5)'), -3);
  assert.equal(value('round(0.4)'), 0);
  assert.equal(value('round(-0.4)'), 0);
});

test('the int32 window edge and the big.Float path past it', () => {
  assert.equal(value('abs(-2147483648)'), 2147483648);
  assert.equal(value('ceil(2147483647.0)'), 2147483647);
  // Past the window the operand is rounded to 64 significant bits first, as OPA does.
  assert.equal(
    rego({ modules: [], query: 'x := ceil(123456789012345678901234567890)' }).includes('123456789012345678899921813504'),
    true,
  );
  assert.equal(
    rego({ modules: [], query: 'x := abs(-123456789012345678901234567890)' }).includes('123456789012345678900000000000'),
    true,
  );
});

test('a non-number operand is the operand type error in strict mode', () => {
  assert.throws(
    () => rego({ modules: [], query: 'x := abs(input)', input: '"a"', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'abs: operand 1 must be number but got string',
  );
  assert.equal(rego({ modules: [], query: 'x := abs(input)', input: '"a"' }), '[]');
});
