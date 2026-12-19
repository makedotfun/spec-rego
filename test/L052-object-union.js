import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
test('object.union deep merge, right wins', () => {
  assert.deepEqual(bound('x := object.union({"a":{"b":1,"c":2}},{"a":{"b":9},"d":7})'), [{ a: { b: 9, c: 2 }, d: 7 }]);
  assert.deepEqual(bound('x := object.union({"a":1},{"a":{"b":2}})'), [{ a: { b: 2 } }]);
  assert.deepEqual(bound('x := object.union_n([{"a":1},{"a":2,"b":3}])'), [{ a: 2, b: 3 }]);
  assert.deepEqual(bound('x := object.union_n([])'), [{}]);
  assert.throws(() => rego({ query: 'x := object.union(input.a,{})', input: '{"a":[]}', strict: true }),
    { code: 'eval_type_error', message: 'object.union: operand 1 must be object but got array' });
});
