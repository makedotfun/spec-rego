import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';
import { num } from '../src/core/number.js';

const run = (op, ...values) => builtinOf('bits.' + op).fn(values.map(num)).text;

test('arithmetic right shifts sign extend for negatives', () => {
  assert.equal(run('rsh', -17, 2), '-5');
  assert.equal(run('rsh', -1, 180), '-1');
  assert.equal(run('rsh', 2, 150), '0');
  assert.equal(run('lsh', -3, 0), '-3');
});

test('keeps low bits well beyond the range of JS numbers', () => {
  const a = (1n << 152n) + 7n;
  assert.equal(run('and', a, 15), '7');
  assert.equal(run('or', a, 8), String(a + 8n));
  assert.equal(run('xor', a, 2), String(a - 2n));
  assert.equal(run('negate', a), String(-a - 1n));
  assert.equal(run('lsh', 3, 133), String(3n << 133n));
});

test('integer-valued exponent and fractional inputs stay exact', () => {
  assert.equal(run('xor', '1e30', '1.00'), String(10n ** 30n + 1n));
  assert.equal(run('lsh', '-42.0', '2e0'), '-168');
  assert.equal(run('negate', '-0.0'), '-1');
});

test('rejects fractions before checking the sign of a shift count', () => {
  assert.throws(() => run('lsh', 2, '-0.1'), {
    message: 'bits.lsh: operand 2 must be integer number but got floating-point number',
  });
  for (const op of ['lsh','rsh']) {
    assert.throws(() => run(op, 0, -1), {
      code: 'eval_type_error', message: 'bits.' + op + ': operand 2 must be an unsigned integer number but got a negative integer',
    });
  }
});

test('invalid values report the failing position in strict queries', () => {
  const args = { query: 'x = bits.and(7,input)', input: 'false' };
  assert.deepEqual(JSON.parse(rego(args)), []);
  assert.throws(() => rego({ ...args, strict: true }), {
    code: 'eval_type_error', message: 'bits.and: operand 2 must be integer but got boolean',
  });
});

test('nested bitwise operations preserve high and low bits', () => {
  const query = 'x = bits.xor(bits.lsh(1,80), 3)';
  assert.ok(rego({ query }).includes(String((1n << 80n) + 3n)));
});
