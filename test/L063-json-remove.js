// L063-json-remove: json.remove (DESIGN.md "Leaves", group G03-json-paths). Expected outcomes are OPA v1.23.0's:
// the same paths and tree as json.filter (strings with leading slashes dropped and `~1`/`~0` unescaped, or arrays
// of segments of any type); removing drops what a leaf names, keeps everything else whole, closes arrays up, and
// leaves emptied objects standing as {}.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings.x);
const remove = (object, paths, opts) => run(`x = json.remove(${object}, ${paths})`, opts);
const holds = (query, opts) => assert.deepEqual(run(`x = (${query})`, opts), [true]);
const fails = (query, message, opts = {}) => {
  assert.throws(() => run(query, { strict: true, ...opts }), (err) => {
    assert.equal(err.code, 'eval_type_error');
    assert.equal(err.message, message);
    return true;
  });
};
const viaInput = (value) => ({ input: JSON.stringify({ x: value }) });

test('the documented shapes: nested paths, several roots, shared roots, conflicts', () => {
  const obj = '{"a": {"b": {"c": 7, "d": 8}}, "e": 9}';
  assert.deepEqual(remove(obj, '{"a/b/c"}'), [{ a: { b: { d: 8 } }, e: 9 }]);
  assert.deepEqual(remove(obj, '{"a/b/c", "e"}'), [{ a: { b: { d: 8 } } }]);
  assert.deepEqual(remove(obj, '["a/b/c", "e"]'), [{ a: { b: { d: 8 } } }]);
  assert.deepEqual(remove('{"a": {"b": {"c": 7, "d": 8}, "e": 9}}', '{"a/b/c", "a/e"}'), [{ a: { b: { d: 8 } } }]);
  assert.deepEqual(remove('{"a": {"b": 7}, "c": 1}', '{"a", "a/b"}'), [{ c: 1 }]);
  assert.deepEqual(remove(obj, '{["a", "b", "c"], ["e"]}'), [{ a: { b: { d: 8 } } }]);
  assert.deepEqual(remove('{"a": {"b": {"c": 7, "d": 8, "x": 0}}, "e": 9}', '{"a/b/d", ["a", "b", "c"]}'),
    [{ a: { b: { x: 0 } }, e: 9 }]);
});

test('empty paths remove nothing, not even the root; emptied objects stand', () => {
  assert.deepEqual(remove('{"a": 7}', 'set()'), [{ a: 7 }]);
  assert.deepEqual(remove('{"a": 7}', '[]'), [{ a: 7 }]);
  assert.deepEqual(remove('{"a": 7}', '{""}'), [{ a: 7 }]);
  assert.deepEqual(remove('{"a": 7}', '{[]}'), [{ a: 7 }]);
  assert.deepEqual(remove('{}', '{"a/b"}'), [{}]);
  assert.deepEqual(remove('{"a": {"b": 7}, "c": 1}', '{"a", "c"}'), [{}]);
  assert.deepEqual(remove('{"a": {"b": 7}, "c": 1}', '{"a/b", "c"}'), [{ a: {} }]);
});

test('string paths: leading slashes dropped, empty segments kept, ~ escapes undone', () => {
  assert.deepEqual(remove('{"a": {"b": 1, "c": 2}}', '{"/a/b"}'), [{ a: { c: 2 } }]);
  assert.deepEqual(remove('{"a": {"b": 1, "c": 2}}', '{"///a/b"}'), [{ a: { c: 2 } }]);
  assert.deepEqual(remove('{"": 1, "a": 2}', '{"/"}'), [{ a: 2 }]);
  assert.deepEqual(remove('{"a": {"": 1, "b": 2}}', '{"a/"}'), [{ a: { b: 2 } }]);
  assert.deepEqual(remove('{"a/b": 1, "a": 2}', '{"a~1b"}'), [{ a: 2 }]);
  assert.deepEqual(remove('{"a~b": 1, "c": 2}', '{"a~0b"}'), [{ c: 2 }]);
  assert.deepEqual(remove('{"~1": 1, "/": 2}', '{"~01"}'), [{ '/': 2 }]);
});

test('a scalar under a subtree stands; a leaf drops it; absent names are ignored', () => {
  assert.deepEqual(remove('{"a": 1}', '{"a/b"}'), [{ a: 1 }]);
  assert.deepEqual(remove('{"a": null, "b": 1}', '{"a/b"}'), [{ a: null, b: 1 }]);
  assert.deepEqual(remove('{"a": null, "b": 1}', '{"a"}'), [{ b: 1 }]);
  assert.deepEqual(remove('{"a": 1}', '{"zzz", "a/b/c"}'), [{ a: 1 }]);
  assert.deepEqual(remove('{"a": {"b": 1}}', '{"a/zzz"}'), [{ a: { b: 1 } }]);
});

test('arrays: indices by decimal text only, dropped elements close up', () => {
  const obj = '{"a": [{"b": 7, "c": 8}, {"d": 9}]}';
  assert.deepEqual(remove(obj, '{"a/0/b", "a/1"}'), [{ a: [{ c: 8 }] }]);
  assert.deepEqual(remove('{"a": [1, 2, 3]}', '{"a/0", "a/2"}'), [{ a: [2] }]);
  assert.deepEqual(remove('{"a": [10, 20, 30]}', '{"a/01", "a/-1", "a/3"}'), [{ a: [10, 20, 30] }]);
  assert.deepEqual(remove('{"a": [10, 20]}', '{["a", 0]}'), [{ a: [10, 20] }]);
  assert.deepEqual(remove('{"a": [[1, 2], [3, 4]]}', '{"a/1/0"}'), [{ a: [[1, 2], [4]] }]);
  assert.deepEqual(remove('{"a": [{"1": ["b", "c", "d"]}, {"x": "y"}]}', '{"a/0/1/2"}'),
    [{ a: [{ 1: ['b', 'c'] }, { x: 'y' }] }]);
});

test('sets and non-string keys: segments match by whole value', () => {
  assert.deepEqual(remove('{"s": {1, 2, 3}}', '{["s", 2]}'), [{ s: [1, 3] }]);
  assert.deepEqual(remove('{"s": {1, 2, 3}}', '{"s/2"}'), [{ s: [1, 2, 3] }]);
  holds('json.remove({1: "one", true: "t", null: "n", "s": 1}, {[1], [true]}) == {null: "n", "s": 1}');
  holds('json.remove({[1, 2]: "arr", {3}: "set"}, {[[1, 2]]}) == {{3}: "set"}');
  holds('json.remove({"s": {{"a": 1, "b": 2}, {"a": 1, "b": 3}}}, {["s", {"a": 1, "b": 2}, "b"]}) == {"s": {{"a": 1}, {"a": 1, "b": 3}}}');
  holds('json.remove({"s": {{"a": 1, "b": 2}, {"a": 1, "b": 3}}}, {["s", {"a": 1, "b": 2}]}) == {"s": {{"a": 1, "b": 3}}}');
});

test('a leaf dominates its subtree in either order; duplicates collapse', () => {
  const obj = '{"a": {"b": 1, "c": 2}, "d": 3}';
  assert.deepEqual(remove(obj, '["a/b", "a"]'), [{ d: 3 }]);
  assert.deepEqual(remove(obj, '["a", "a/b"]'), [{ d: 3 }]);
  assert.deepEqual(remove(obj, '["a/b", "a/b"]'), [{ a: { c: 2 }, d: 3 }]);
  assert.deepEqual(remove('{"a": 1, "b": 2}', '{["a"], "a"}'), [{ b: 2 }]);
});

test('the input value is not changed by removing from it', () => {
  const modules = ['package test\np := [json.remove(o, {"a"}), json.remove(o, {"a/b"}), o] if { o := {"a": {"b": 2, "c": 3}} }'];
  assert.deepEqual(run('x = data.test.p', { modules }), [[{}, { a: { c: 3 } }, { a: { b: 2, c: 3 } }]]);
});

test('operand 1 must be an object, in OPA words; not strict, the call is undefined', () => {
  for (const [value, type] of [['foo', 'string'], [22, 'number'], [true, 'boolean'], [['a', 'b'], 'array'], [null, 'null']]) {
    fails('x = json.remove(input.x, {"a/b/c"})', `json.remove: operand 1 must be object but got ${type}`, viaInput(value));
    assert.deepEqual(run('x = json.remove(input.x, {"a/b/c"})', viaInput(value)), []);
  }
  fails('x = json.remove(input.x, input.y)', 'json.remove: operand 1 must be object but got string', { input: '{"x": "foo", "y": 5}' });
});

test('operand 2 must be a set or array of string paths or segment arrays', () => {
  for (const [value, type] of [['foo', 'string'], [22, 'number'], [true, 'boolean'], [{ y: 123 }, 'object'], [null, 'null']]) {
    fails('x = json.remove({"a": 1}, input.x)', `json.remove: operand 2 must be one of {set, array} but got ${type}`, viaInput(value));
    assert.deepEqual(run('x = json.remove({"a": 1}, input.x)', viaInput(value)), []);
  }
  const bad = (type) => `json.remove: operand 2 must be one of {set, array} containing string paths or array of path segments but got ${type}`;
  fails('x = json.remove({"a": 1}, input.x)', bad('number'), viaInput(['a', 1, 2, 3]));
  fails('x = json.remove({"a": 1}, input.x)', bad('object'), viaInput(['a', { x: 1 }, { y: 2 }]));
  fails('x = json.remove({"a": 1}, input.x)', bad('boolean'), viaInput([true, null]));
  fails('x = json.remove({"a": 1}, input.x)', bad('null'), viaInput([null]));
  // A set with a number element (a conformance case examples/ leaves out), reached through a variable.
  const modules = ['package test\np := json.remove({"a": 1}, paths) if { paths := {"a", 1} }'];
  fails('x = data.test.p', bad('number'), { modules });
});
