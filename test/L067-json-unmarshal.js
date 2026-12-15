// L067-json-unmarshal: json.unmarshal, json.is_valid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const run = (q, opts = {}) => JSON.parse(rego({ query: q, ...opts })).map((r) => r.bindings.x);

test('unmarshal parses values, numbers keep exactness, last key wins', () => {
  assert.deepEqual(run('x = json.unmarshal("[{\\"foo\\":[1,2,3]}]")'), [[{ foo: [1, 2, 3] }]]);
  assert.deepEqual(run('x = json.unmarshal("{\\"a\\":1,\\"a\\":2}")'), [{ a: 2 }]);
  assert.deepEqual(run('x = json.unmarshal("1e400") > 1'), [true]);
  assert.deepEqual(run('x = json.unmarshal(" \\"s\\" ")'), ['s']);
  assert.deepEqual(run('x = json.unmarshal("null")'), [null]);
  assert.deepEqual(run('x = json.unmarshal("\\"\\\\ud800\\"")'), ['�']);
  assert.deepEqual(run('x = json.unmarshal("{\\"\\\\ud83d\\\\ude00\\": true}")'), [{ '😀': true }]);
});

test('bad text and huge exponents are undefined, builtin error strict', () => {
  assert.deepEqual(run('x = json.unmarshal("{")'), []);
  assert.deepEqual(run('x = json.unmarshal("")'), []);
  assert.deepEqual(run('x = json.unmarshal("{\\"a\\": 1e40000}")'), []);
  assert.deepEqual(run('x = json.unmarshal("1 2")'), []);
  assert.throws(
    () => run('x = json.unmarshal("{")', { strict: true }),
    (e) => e.code === 'eval_builtin_error' && e.message.startsWith('json.unmarshal: '),
  );
  assert.throws(
    () => run('x = json.unmarshal(input)', { strict: true, input: '1' }),
    (e) => e.code === 'eval_type_error' && e.message === 'json.unmarshal: operand 1 must be string but got number',
  );
});

test('is_valid', () => {
  assert.deepEqual(run('x = json.is_valid("")'), [false]);
  assert.deepEqual(run('x = json.is_valid("  ")'), [false]);
  assert.deepEqual(run('x = json.is_valid("{\\"json\\": \\"ok\\"}")'), [true]);
  assert.deepEqual(run('x = json.is_valid("plainstring")'), [false]);
  assert.deepEqual(run('x = json.is_valid(input)', { input: '1', strict: true }), [false]);
  assert.deepEqual(run('x = json.is_valid("[1,]")'), [false]);
});
