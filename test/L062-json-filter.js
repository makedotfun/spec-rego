import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
test('json.filter paths, arrays, conflicts, escapes, errors', () => {
  assert.deepEqual(bound('x := json.filter({"a":{"b":{"c":7,"d":8}},"e":9},{"a/b/c","e"})'), [{ a: { b: { c: 7 } }, e: 9 }]);
  assert.deepEqual(bound('x := json.filter({"a":[{"b":7,"c":8},{"d":9}]},{"a/0/b","a/1"})'), [{ a: [{ b: 7 }, { d: 9 }] }]);
  assert.deepEqual(bound('x := json.filter({"a":[{"1":["b","c","d"]},{"x":"y"}]},{"a/0/1/2"})'), [{ a: [{ 1: ['d'] }] }]);
  assert.deepEqual(bound('x := json.filter({"a":{"b":7}},{"a","a/b"})'), [{ a: { b: 7 } }]);
  assert.deepEqual(bound('x := json.filter({"a":{"b":7}},{"a/b","a"})'), [{ a: { b: 7 } }]);
  assert.deepEqual(bound('x := json.filter({"a":7},set())'), [{}]);
  assert.deepEqual(bound('x := json.filter({},{"a/b"})'), [{}]);
  assert.deepEqual(bound('x := json.filter({"a":{}},{"a/b"})'), [{ a: {} }]);
  assert.deepEqual(bound('x := json.filter({"a":7},{"a/b"})'), [{ a: 7 }]);
  assert.deepEqual(bound('x := json.filter({"a":7,"b":1},{""})'), [{ a: 7, b: 1 }]);
  assert.deepEqual(bound('x := json.filter({"a/b":1,"m~n":8,"a":2},{"/a~1b","m~0n"})'), [{ 'a/b': 1, 'm~n': 8 }]);
  assert.deepEqual(bound('x := json.filter({"a":{"b":7}},{["a","b"]})'), [{ a: { b: 7 } }]);
  assert.deepEqual(bound('x := json.filter({"a":[10,20,30]},{"a/2"})'), [{ a: [30] }]);
  assert.throws(() => rego({ query: 'x := json.filter(input.x,{"a"})', input: '{"x":"foo"}', strict: true }),
    { code: 'eval_type_error', message: 'json.filter: operand 1 must be object but got string' });
  assert.throws(() => rego({ query: 'x := json.filter({},input.x)', input: '{"x":["a",1]}', strict: true }),
    { code: 'eval_type_error', message: 'json.filter: operand 2 must be one of {set, array} containing string paths or array of path segments but got number' });
  assert.throws(() => rego({ query: 'x := json.filter({},input.x)', input: '{"x":"a"}', strict: true }),
    { code: 'eval_type_error', message: 'json.filter: operand 2 must be one of {set, array} but got string' });
});
