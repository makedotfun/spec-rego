import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const patch = (doc, patches) => bound(`x := json.patch(${doc}, ${patches})`);

test('json.patch object/array ops, root, escapes, failures undefined', () => {
  assert.deepEqual(patch('{"foo":"bar"}', '[{"op":"add","path":"/baz","value":"qux"}]'), [{ baz: 'qux', foo: 'bar' }]);
  assert.deepEqual(patch('{"foo":["bar","baz"]}', '[{"op":"add","path":"/foo/1","value":"qux"}]'), [{ foo: ['bar', 'qux', 'baz'] }]);
  assert.deepEqual(patch('[1,2]', '[{"op":"add","path":"/-","value":3}]'), [[1, 2, 3]]);
  assert.deepEqual(patch('{"foo":"bar"}', '[{"op":"replace","path":"","value":{"baz":1}}]'), [{ baz: 1 }]);
  assert.deepEqual(patch('{"a/b":1,"m~n":8}', '[{"op":"test","path":"/a~1b","value":1},{"op":"test","path":"/m~0n","value":8}]'), [{ 'a/b': 1, 'm~n': 8 }]);
  assert.deepEqual(patch('{"foo":1}', '[{"op":"move","from":"/foo","path":"/bar"}]'), [{ bar: 1 }]);
  assert.deepEqual(patch('{"foo":1}', '[{"op":"copy","from":"/foo","path":"/bar"}]'), [{ bar: 1, foo: 1 }]);
  assert.deepEqual(patch('{"foo":1}', '[{"op":"remove","path":"/foo"}]'), [{}]);
  assert.deepEqual(patch('{"foo":1}', '[]'), [{ foo: 1 }]);
  // failures: missing parent, bad index, leading zeros, test mismatch, unknown op, missing value
  assert.deepEqual(patch('{"q":1}', '[{"op":"add","path":"/a/b","value":1}]'), []);
  assert.deepEqual(patch('[1,2,3]', '[{"op":"add","path":"1.2","value":"foo"}]'), []);
  assert.deepEqual(patch('["foo"]', '[{"op":"test","path":"/00","value":"foo"}]'), []);
  assert.deepEqual(patch('{"foo":1}', '[{"op":"test","path":"/foo","value":2}]'), []);
  assert.deepEqual(patch('{"foo":1}', '[{"op":"spam","path":"/foo","value":1}]'), []);
  assert.deepEqual(patch('[1]', '[{"op":"add","path":"/-"}]'), []);
  assert.deepEqual(patch('{"foo":1}', '[{"op":"move","from":"/foo","path":"/foo/bar"}]'), []);
});

test('json.patch sets and array-of-segments paths (OPA extension)', () => {
  assert.deepEqual(bound('x := json.patch({"foo":{"a","b","c"}},[{"op":"remove","path":"foo/b"}]).foo'), [['a', 'c']]);
  assert.deepEqual(bound('x := json.patch({"foo":{"a","b","c"}},[{"op":"add","path":"foo/d","value":"d"}]).foo'), [['a', 'b', 'c', 'd']]);
  assert.deepEqual(patch('{"foo":{"a","b"}}', '[{"op":"add","path":"foo/d","value":"e"}]'), []);
  assert.deepEqual(patch('{[1]}', '[{"op":"add","path":[[1],1],"value":2}]'), [[[1, 2]]]);
});

test('json.pointer_escape', () => {
  assert.deepEqual(bound('x := json.pointer_escape("")'), ['']);
  assert.deepEqual(bound('x := json.pointer_escape("a/b~c")'), ['a~1b~0c']);
  assert.deepEqual(bound('x := json.pointer_escape("~1")'), ['~01']);
  assert.deepEqual(bound('x := json.patch({},[{"op":"add","path":"/a~1b~0c","value":1}])'), [{ 'a/b~c': 1 }]);
});
