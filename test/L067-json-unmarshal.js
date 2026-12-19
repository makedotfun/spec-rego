import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
test('json.unmarshal and json.is_valid', () => {
  assert.deepEqual(bound('x := json.unmarshal("[{\\"foo\\":[1,2,3]}]")'), [[{ foo: [1, 2, 3] }]]);
  assert.deepEqual(bound('x := json.unmarshal("{\\"a\\":1,\\"a\\":2}")'), [{ a: 2 }]);
  assert.deepEqual(bound('x := json.unmarshal("\\"\\\\ud800\\"")'), ['\ufffd']);
  assert.deepEqual(bound('x := json.unmarshal(" 1e400 ") > 1'), [true]);
  assert.deepEqual(bound('x := json.unmarshal("{\\"a\\": [1e40000]}")'), []);
  assert.deepEqual(bound('x := json.is_valid("")'), [false]);
  assert.deepEqual(bound('x := json.is_valid("  ")'), [false]);
  assert.deepEqual(bound('x := json.is_valid("{\\"json\\": \\"ok\\"}")'), [true]);
  assert.deepEqual(bound('x := json.is_valid(input.foo)', { input: '{"foo": 1}' }), [false]);
  assert.throws(() => rego({ query: 'x := json.unmarshal(input.foo)', input: '{"foo": 1}', strict: true }),
    { code: 'eval_type_error', message: 'json.unmarshal: operand 1 must be string but got number' });
  assert.throws(() => rego({ query: 'x := json.unmarshal("{")', strict: true }),
    { code: 'eval_builtin_error', message: 'json.unmarshal: unexpected end of JSON input' });
});
