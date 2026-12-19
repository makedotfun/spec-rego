import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
test('json.remove paths, arrays, conflicts, errors', () => {
  assert.deepEqual(bound('x := json.remove({"a":{"b":{"c":7,"d":8}},"e":9},{"a/b/c","e"})'), [{ a: { b: { d: 8 } } }]);
  assert.deepEqual(bound('x := json.remove({"a":[{"b":7,"c":8},{"d":9}]},{"a/0/b","a/1"})'), [{ a: [{ c: 8 }] }]);
  assert.deepEqual(bound('x := json.remove({"a":{"b":7},"c":1},{"a","a/b"})'), [{ c: 1 }]);
  assert.deepEqual(bound('x := json.remove({"a":7},set())'), [{ a: 7 }]);
  assert.deepEqual(bound('x := json.remove({"a":7},{["a"]})'), [{}]);
  assert.deepEqual(bound('x := json.remove({"a/b":1,"m~n":8,"a":2},{"/a~1b","m~0n"})'), [{ a: 2 }]);
  assert.deepEqual(bound('x := json.remove({"a":7,"b":1},{""})'), [{}]);
  assert.throws(() => rego({ query: 'x := json.remove(input.x,{"a"})', input: '{"x":"foo"}', strict: true }),
    { code: 'eval_type_error', message: 'json.remove: operand 1 must be object but got string' });
  assert.throws(() => rego({ query: 'x := json.remove({},input.x)', input: '{"x":["a",1]}', strict: true }),
    { code: 'eval_type_error', message: 'json.remove: operand 2 must be one of {set, array} containing string paths or array of path segments but got number' });
});
