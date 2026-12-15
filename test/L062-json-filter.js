// L062-json-filter: json.filter (DESIGN.md "Leaves", group G03-json-paths). Expected outcomes are OPA v1.23.0's:
// paths are strings (leading slashes dropped, cut on `/`, `~1`/`~0` unescaped) or arrays of segments of any type,
// gathered into one tree where a leaf keeps the whole value; filtering keeps what the tree names — object keys,
// array indices by their decimal text, set elements by whole value — and a scalar under a subtree stands.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings.x);
const filter = (object, paths, opts) => run(`x = json.filter(${object}, ${paths})`, opts);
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
  assert.deepEqual(filter(obj, '{"a/b/c"}'), [{ a: { b: { c: 7 } } }]);
  assert.deepEqual(filter(obj, '{"a/b/c", "e"}'), [{ a: { b: { c: 7 } }, e: 9 }]);
  assert.deepEqual(filter(obj, '["a/b/c", "e"]'), [{ a: { b: { c: 7 } }, e: 9 }]);
  assert.deepEqual(filter('{"a": {"b": {"c": 7, "d": 8}, "e": 9}}', '{"a/b/c", "a/e"}'), [{ a: { b: { c: 7 }, e: 9 } }]);
  assert.deepEqual(filter('{"a": {"b": 7}}', '{"a", "a/b"}'), [{ a: { b: 7 } }]);
  assert.deepEqual(filter(obj, '{["a", "b", "c"], ["e"]}'), [{ a: { b: { c: 7 } }, e: 9 }]);
  assert.deepEqual(filter(obj, '{"a/b/d", ["a", "b", "c"]}'), [{ a: { b: { c: 7, d: 8 } } }]);
});

test('empty paths name nothing; empty containers stay empty', () => {
  assert.deepEqual(filter('{"a": 7}', 'set()'), [{}]);
  assert.deepEqual(filter('{"a": 7}', '[]'), [{}]);
  assert.deepEqual(filter('{}', '{"a/b"}'), [{}]);
  assert.deepEqual(filter('{"a": 7}', '{""}'), [{}]);
  assert.deepEqual(filter('{"a": 7}', '[""]'), [{}]);
  assert.deepEqual(filter('{"a": 7}', '{[]}'), [{}]);
  assert.deepEqual(filter('{"a": 7}', '{"", "a"}'), [{ a: 7 }]);
});

test('string paths: leading slashes dropped, empty segments kept, ~ escapes undone', () => {
  assert.deepEqual(filter('{"a": {"b": 1, "c": 2}}', '{"/a/b"}'), [{ a: { b: 1 } }]);
  assert.deepEqual(filter('{"a": {"b": 1, "c": 2}}', '{"///a/b"}'), [{ a: { b: 1 } }]);
  assert.deepEqual(filter('{"": 1, "a": 2}', '{"/"}'), [{ '': 1 }]);
  assert.deepEqual(filter('{"": 1, "a": 2}', '{"///"}'), [{ '': 1 }]);
  assert.deepEqual(filter('{"a": {"": 1, "b": 2}}', '{"a/"}'), [{ a: { '': 1 } }]);
  assert.deepEqual(filter('{"a": {"": {"b": 1, "c": 2}}}', '{"a//b"}'), [{ a: { '': { b: 1 } } }]);
  assert.deepEqual(filter('{"a/b": 1, "a": 2}', '{"a~1b"}'), [{ 'a/b': 1 }]);
  assert.deepEqual(filter('{"a~b": 1}', '{"a~0b"}'), [{ 'a~b': 1 }]);
  assert.deepEqual(filter('{"~1": 1, "/": 2}', '{"~01"}'), [{ '~1': 1 }]);
  assert.deepEqual(filter('{"~": 1}', '{"~0"}'), [{ '~': 1 }]);
  assert.deepEqual(filter('{"a~2b": 1}', '{"a~2b"}'), [{ 'a~2b': 1 }]);
});

test('a scalar under a subtree stands; names the value does not hold are ignored', () => {
  assert.deepEqual(filter('{"a": 1}', '{"a/b"}'), [{ a: 1 }]);
  assert.deepEqual(filter('{"a": null}', '{"a/b/c"}'), [{ a: null }]);
  assert.deepEqual(filter('{"a": "s", "b": true}', '{"a/x", "b/y/z"}'), [{ a: 's', b: true }]);
  assert.deepEqual(filter('{"a": 1}', '{"zzz", "a/b/c/d"}'), [{ a: 1 }]);
  assert.deepEqual(filter('{"a": {"b": 1}}', '{"a/zzz"}'), [{ a: {} }]);
});

test('arrays: indices by decimal text only, kept elements close up', () => {
  const obj = '{"a": [{"b": 7, "c": 8}, {"d": 9}]}';
  assert.deepEqual(filter(obj, '{"a/0/b", "a/1"}'), [{ a: [{ b: 7 }, { d: 9 }] }]);
  assert.deepEqual(filter('{"a": [10, 20, 30]}', '{"a/2"}'), [{ a: [30] }]);
  assert.deepEqual(filter('{"a": [10, 20, 30]}', '{"a/01", "a/-1", "a/3", "a/x"}'), [{ a: [] }]);
  assert.deepEqual(filter('{"a": [10, 20]}', '{["a", 0]}'), [{ a: [] }]);
  assert.deepEqual(filter('{"a": [[1, 2], [3, 4]]}', '{"a/1/0"}'), [{ a: [[3]] }]);
  assert.deepEqual(filter('{"a": [{"1": ["b", "c", "d"]}, {"x": "y"}]}', '{"a/0/1/2"}'), [{ a: [{ 1: ['d'] }] }]);
});

test('sets and non-string keys: segments match by whole value', () => {
  assert.deepEqual(filter('{"s": {1, 2, 3}}', '{["s", 2]}'), [{ s: [2] }]);
  assert.deepEqual(filter('{"s": {1, 2, 3}}', '{"s/2"}'), [{ s: [] }]);
  holds('json.filter({1: "one", true: "t", null: "n", "s": 1}, {[1], [true], [null]}) == {1: "one", true: "t", null: "n"}');
  holds('json.filter({[1, 2]: "arr", {3}: "set", {"k": 1}: "obj"}, {[[1, 2]], [{3}], [{"k": 1}]}) == {[1, 2]: "arr", {3}: "set", {"k": 1}: "obj"}');
  holds('json.filter({"s": {{"a": 1, "b": 2}, {"a": 1, "b": 3}}}, {["s", {"a": 1, "b": 2}, "a"]}) == {"s": {{"a": 1}}}');
  // Two set elements filtering to one value collapse into one element.
  holds('json.filter({"s": {{"a": 1, "b": 2}, {"a": 1, "c": 3}}}, {["s", {"a": 1, "b": 2}, "a"], ["s", {"a": 1, "c": 3}, "a"]}) == {"s": {{"a": 1}}}');
});

test('a leaf dominates its subtree in either order; duplicates collapse', () => {
  const obj = '{"a": {"b": 1, "c": 2}, "d": 3}';
  assert.deepEqual(filter(obj, '["a/b", "a"]'), [{ a: { b: 1, c: 2 } }]);
  assert.deepEqual(filter(obj, '["a", "a/b"]'), [{ a: { b: 1, c: 2 } }]);
  assert.deepEqual(filter(obj, '["a/b", "a/b", "a"]'), [{ a: { b: 1, c: 2 } }]);
  assert.deepEqual(filter('{"a": 1}', '{["a"], "a"}'), [{ a: 1 }]);
});

test('the input value is not changed by filtering it', () => {
  const modules = ['package test\np := [json.filter(o, {"a/b"}), json.filter(o, {"a/c"}), o] if { o := {"a": {"b": 2, "c": 3}} }'];
  assert.deepEqual(run('x = data.test.p', { modules }), [[{ a: { b: 2 } }, { a: { c: 3 } }, { a: { b: 2, c: 3 } }]]);
});

test('operand 1 must be an object, in OPA words; not strict, the call is undefined', () => {
  for (const [value, type] of [['foo', 'string'], [22, 'number'], [true, 'boolean'], [['a'], 'array'], [null, 'null']]) {
    fails('x = json.filter(input.x, {"a"})', `json.filter: operand 1 must be object but got ${type}`, viaInput(value));
    assert.deepEqual(run('x = json.filter(input.x, {"a"})', viaInput(value)), []);
  }
  // Operand 1 is checked before operand 2.
  fails('x = json.filter(input.x, input.y)', 'json.filter: operand 1 must be object but got string', { input: '{"x": "foo", "y": 5}' });
});

test('operand 2 must be a set or array of string paths or segment arrays', () => {
  for (const [value, type] of [['a', 'string'], [22, 'number'], [true, 'boolean'], [{ y: 1 }, 'object'], [null, 'null']]) {
    fails('x = json.filter({"a": 1}, input.x)', `json.filter: operand 2 must be one of {set, array} but got ${type}`, viaInput(value));
    assert.deepEqual(run('x = json.filter({"a": 1}, input.x)', viaInput(value)), []);
  }
  const bad = (type) => `json.filter: operand 2 must be one of {set, array} containing string paths or array of path segments but got ${type}`;
  fails('x = json.filter({"a": 1}, input.x)', bad('number'), viaInput(['a', 1, 2]));
  fails('x = json.filter({"a": 1}, input.x)', bad('object'), viaInput(['a', { x: 1 }]));
  fails('x = json.filter({"a": 1}, input.x)', bad('boolean'), viaInput([true, null]));
  fails('x = json.filter({"a": 1}, input.x)', bad('null'), viaInput([null]));
  // A bad element of a set of paths, reached through a variable the type checker cannot settle.
  const modules = ['package test\np := json.filter({"a": 1}, paths) if { paths := {"a", 1} }'];
  fails('x = data.test.p', bad('number'), { modules });
});
