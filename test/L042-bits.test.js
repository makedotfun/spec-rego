import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';
import { parseJSON } from '../src/core/json.js';

function run(example) {
  return JSON.parse(rego({
    modules: example.modules,
    data: example.data,
    query: example.query,
    strict: example.strict,
    ...(example.input === undefined ? {} : { input: example.input }),
  }));
}

test('generated L042 public examples pass through the public API', () => {
  const cases = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../examples/L042-bits.json'), 'utf8'));
  assert.equal(cases.length, 19);
  for (const example of cases) {
    if (example.expect.error) {
      assert.throws(() => run(example), (e) => e.code === example.expect.error.code && e.message.includes(example.expect.error.contains), example.id);
    } else {
      assert.deepEqual(run(example).map((row) => row.bindings ?? {}), example.expect.result, example.id);
    }
  }
});

test('bits edge cases: negatives, big integers, exponent integers, errors', () => {
  const q = (expr) => JSON.parse(rego({ query: expr, input: '{"x": "1"}' }))[0].expressions[0].value;
  assert.equal(q('bits.and(-1, 255)'), 255);
  assert.equal(q('bits.or(-8, 7)'), -1);
  assert.equal(q('bits.xor(-1, -1)'), 0);
  assert.equal(q('bits.negate(0)'), -1);
  assert.equal(q('bits.negate(-1)'), 0);
  assert.equal(q('bits.rsh(-8, 2)'), -2);
  assert.equal(q('bits.rsh(-1, 100)'), -1);
  assert.ok(rego({ query: 'bits.lsh(1, 64)' }).includes('18446744073709551616'));
  assert.equal(q('bits.and(1e3, 1023)'), 1000);
  assert.equal(q('bits.and(2.0, 3)'), 2);
  assert.throws(() => builtinOf('bits.and').fn(['1', parseJSON('1')], {}), /bits\.and: operand 1 must be number but got string/);
  assert.throws(() => JSON.parse(rego({ query: 'bits.lsh(1, 1.5)', strict: true })), /must be integer number but got floating-point number/);
  assert.throws(() => JSON.parse(rego({ query: 'bits.rsh(1, -2)', strict: true })), /must be an unsigned integer number but got a negative integer/);
});
