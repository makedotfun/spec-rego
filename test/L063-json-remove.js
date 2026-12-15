// L063-json-remove: json.remove. Expected outcomes are OPA v1.23.0's: paths are strings (leading slashes
// dropped, cut on `/`, `~1`/`~0` unescaped) or arrays of segments of any type, gathered into one tree where a
// leaf drops the whole value; removing keeps everything else whole, closes arrays up, and leaves emptied
// containers standing.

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
  assert.deepEqual(remove('{"a": {"b": {"c": {"d": 1, "e": 2}}}}', '{"a/b/c/d"}'), [{ a: { b: { c: { e: 2 } } } }]);
});

test('empty paths remove nothing, not even the root; emptied containers stand', () => {
  for (const paths of ['set()', '[]', '{""}', '{[]}', '["", []]']) {
    assert.deepEqual(remove('{"a": 7}', paths), [{ a: 7 }]);
  }
  assert.deepEqual(remove('{"a": 7, "b": 8}', '{"", "a"}'), [{ b: 8 }]);
  assert.deepEqual(remove('{}', '{"a/b"}'), [{}]);
  assert.deepEqual(remove('{"a": {"b": 7}, "c": 1}', '{"a", "c"}'), [{}]);
  assert.deepEqual(remove('{"a": {"b": 7}, "c": 1}', '{"a/b", "c"}'), [{ a: {} }]);
  holds('json.remove({"a": [1], "s": {1}, "o": {"b": 1}}, {"a/0", ["s", 1], "o/b"}) == {"a": [], "s": set(), "o": {}}');
});

test('string paths: leading slashes dropped, empty segments kept, ~ escapes undone in order', () => {
  assert.deepEqual(remove('{"a": {"b": 1, "c": 2}}', '{"/a/b"}'), [{ a: { c: 2 } }]);
  assert.deepEqual(remove('{"a": {"b": 1, "c": 2}}', '{"///a/b"}'), [{ a: { c: 2 } }]);
  assert.deepEqual(remove('{"": 1, "a": 2}', '{"/"}'), [{ a: 2 }]);
  assert.deepEqual(remove('{"": 1, "a": 2}', '{"///"}'), [{ a: 2 }]);
  assert.deepEqual(remove('{"a": {"": 1, "b": 2}}', '{"a/"}'), [{ a: { b: 2 } }]);
  assert.deepEqual(remove('{"a": {"": {"b": 1, "c": 2}}}', '{"a//b"}'), [{ a: { '': { c: 2 } } }]);
  assert.deepEqual(remove('{"a/b": 1, "a": 2}', '{"a~1b"}'), [{ a: 2 }]);
  assert.deepEqual(remove('{"a~b": 1, "c": 2}', '{"a~0b"}'), [{ c: 2 }]);
  // `~1` is undone before `~0`: "~01" names the key "~1", not "/".
  assert.deepEqual(remove('{"~1": 1, "/": 2}', '{"~01"}'), [{ '/': 2 }]);
  assert.deepEqual(remove('{"~": 1, "a": 2}', '{"~0"}'), [{ a: 2 }]);
  assert.deepEqual(remove('{"/0": 1, "a": 2}', '{"~10"}'), [{ a: 2 }]);
  assert.deepEqual(remove('{"~0": 1, "a": 2}', '{"~00"}'), [{ a: 2 }]);
  // No other tilde sequence is an escape, and there is no wildcard.
  assert.deepEqual(remove('{"a~2b": 1, "c": 2}', '{"a~2b"}'), [{ c: 2 }]);
  assert.deepEqual(remove('{"a": {"b": 1}, "c": 2}', '{"a/*", "*"}'), [{ a: { b: 1 }, c: 2 }]);
});

test('a scalar under a subtree stands; a leaf drops it; absent names are ignored', () => {
  assert.deepEqual(remove('{"a": 1}', '{"a/b"}'), [{ a: 1 }]);
  assert.deepEqual(remove('{"a": null, "b": 1}', '{"a/b"}'), [{ a: null, b: 1 }]);
  assert.deepEqual(remove('{"a": "s", "b": true}', '{"a/x", "b/y/z"}'), [{ a: 's', b: true }]);
  assert.deepEqual(remove('{"a": null}', '{"a"}'), [{}]);
  assert.deepEqual(remove('{"a": 1}', '{"zzz", "a/b/c"}'), [{ a: 1 }]);
  assert.deepEqual(remove('{"a": {"b": 1}}', '{"a/zzz", "a/b/c/d"}'), [{ a: { b: 1 } }]);
  assert.deepEqual(remove('{"a": [1, 2]}', '{"a/b", "a/5", "a/0/x"}'), [{ a: [1, 2] }]);
});

test('arrays: indices by plain decimal text only, dropped elements close up', () => {
  const obj = '{"a": [{"b": 7, "c": 8}, {"d": 9}]}';
  assert.deepEqual(remove(obj, '{"a/0/b", "a/1"}'), [{ a: [{ c: 8 }] }]);
  assert.deepEqual(remove('{"a": [1, 2, 3]}', '{"a/0", "a/2"}'), [{ a: [2] }]);
  assert.deepEqual(remove('{"a": [10, 20, 30]}', '{"a/01", "a/-1", "a/3", "a/+1", "a/1.0", "a/ 1"}'),
    [{ a: [10, 20, 30] }]);
  // A number segment never indexes an array, and neither does a set or object segment.
  assert.deepEqual(remove('{"a": [10, 20]}', '{["a", 0]}'), [{ a: [10, 20] }]);
  holds('json.remove({"a": [10, 20]}, {["a", {0}], ["a", {"0": 1}]}) == {"a": [10, 20]}');
  assert.deepEqual(remove('{"a": [[1, 2], [3, 4]]}', '{"a/1/0"}'), [{ a: [[1, 2], [4]] }]);
  assert.deepEqual(remove('{"a": [{"1": ["b", "c", "d"]}, {"x": "y"}]}', '{"a/0/1/2"}'),
    [{ a: [{ 1: ['b', 'c'] }, { x: 'y' }] }]);
  // Indices name the original array, even as earlier elements are dropped: no shifting while removing.
  assert.deepEqual(remove('{"a": [{"b": 1, "c": 2}, {"b": 3, "c": 4}, {"b": 5}]}', '{"a/0", "a/1/b", "a/2/b"}'),
    [{ a: [{ c: 4 }, {}] }]);
  assert.deepEqual(remove('{"a": [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}', '{"a/10", "a/0"}'),
    [{ a: [1, 2, 3, 4, 5, 6, 7, 8, 9] }]);
});

test('sets and non-string keys: segments match by whole value', () => {
  assert.deepEqual(remove('{"s": {1, 2, 3}}', '{["s", 2]}'), [{ s: [1, 3] }]);
  assert.deepEqual(remove('{"s": {1, 2, 3}}', '{"s/2"}'), [{ s: [1, 2, 3] }]);
  holds('json.remove({1: "one", true: "t", null: "n", "s": 1}, {[1], [true]}) == {null: "n", "s": 1}');
  // A number key and its decimal text are different keys; 1.0 is the number 1.
  holds('json.remove({1: "num", "1": "str"}, {["1"]}) == {1: "num"}');
  holds('json.remove({1: "num", "1": "str"}, {[1.0]}) == {"1": "str"}');
  holds('json.remove({[1, 2]: "arr", {3}: "set", {"k": 1}: "obj"}, {[[1, 2]], [{"k": 1}]}) == {{3}: "set"}');
  holds('json.remove({"s": {{"a": 1, "b": 2}, {"a": 1, "b": 3}}}, {["s", {"a": 1, "b": 2}, "b"]})'
    + ' == {"s": {{"a": 1}, {"a": 1, "b": 3}}}');
  holds('json.remove({"s": {{"a": 1, "b": 2}, {"a": 1, "b": 3}}}, {["s", {"a": 1, "b": 2}]})'
    + ' == {"s": {{"a": 1, "b": 3}}}');
  // A set element that is itself a set or an array is removed under its subtree.
  holds('json.remove({"s": {{1, 2}, {3}}}, {["s", {1, 2}, 1]}) == {"s": {{2}, {3}}}');
  holds('json.remove({"s": {[1, 2], [3]}}, {["s", [1, 2], "0"]}) == {"s": {[2], [3]}}');
  // Two set elements removing to one value collapse into one element.
  holds('json.remove({"s": {{"a": 1, "b": 2}, {"a": 1, "c": 3}}},'
    + ' {["s", {"a": 1, "b": 2}, "b"], ["s", {"a": 1, "c": 3}, "c"]}) == {"s": {{"a": 1}}}');
  // A scalar set element under a subtree stands.
  holds('json.remove({"s": {1, 2}}, {["s", 1, "x"]}) == {"s": {1, 2}}');
});

test('a leaf dominates its subtree in either order; duplicates and overlaps collapse', () => {
  const obj = '{"a": {"b": 1, "c": 2}, "d": 3}';
  assert.deepEqual(remove(obj, '["a/b", "a"]'), [{ d: 3 }]);
  assert.deepEqual(remove(obj, '["a", "a/b"]'), [{ d: 3 }]);
  assert.deepEqual(remove(obj, '{"a", "a/b", "a/b/c"}'), [{ d: 3 }]);
  assert.deepEqual(remove(obj, '["a/b", "a/b"]'), [{ a: { c: 2 }, d: 3 }]);
  assert.deepEqual(remove('{"a": 1, "b": 2}', '{["a"], "a", "/a"}'), [{ b: 2 }]);
  assert.deepEqual(remove('{"a": [1, 2, 3]}', '["a/1", "a", "a/0"]'), [{}]);
});

test('the input value is not changed by removing from it', () => {
  const modules = ['package test\np := [json.remove(o, {"a"}), json.remove(o, {"a/b"}),'
    + ' json.remove(o, {"a/c", "s/0"}), o] if { o := {"a": {"b": 2, "c": 3}, "s": [1, 2]} }'];
  assert.deepEqual(run('x = data.test.p', { modules }),
    [[{ s: [1, 2] }, { a: { c: 3 }, s: [1, 2] }, { a: { b: 2 }, s: [2] }, { a: { b: 2, c: 3 }, s: [1, 2] }]]);
});

test('operand 1 must be an object, in OPA words; not strict, the call is undefined', () => {
  const cases = [['foo', 'string'], [22, 'number'], [true, 'boolean'], [['a', 'b'], 'array'], [null, 'null']];
  for (const [value, type] of cases) {
    fails('x = json.remove(input.x, {"a/b/c"})',
      `json.remove: operand 1 must be object but got ${type}`, viaInput(value));
    assert.deepEqual(run('x = json.remove(input.x, {"a/b/c"})', viaInput(value)), []);
  }
  // Operand 1 is checked before operand 2.
  fails('x = json.remove(input.x, input.y)', 'json.remove: operand 1 must be object but got string',
    { input: '{"x": "foo", "y": 5}' });
});

test('operand 2 must be a set or array of string paths or segment arrays', () => {
  const cases = [['foo', 'string'], [22, 'number'], [true, 'boolean'], [{ y: 123 }, 'object'], [null, 'null']];
  for (const [value, type] of cases) {
    fails('x = json.remove({"a": 1}, input.x)',
      `json.remove: operand 2 must be one of {set, array} but got ${type}`, viaInput(value));
    assert.deepEqual(run('x = json.remove({"a": 1}, input.x)', viaInput(value)), []);
  }
  const bad = (type) => 'json.remove: operand 2 must be one of {set, array} containing string paths'
    + ` or array of path segments but got ${type}`;
  fails('x = json.remove({"a": 1}, input.x)', bad('number'), viaInput(['a', 1, 2, 3]));
  fails('x = json.remove({"a": 1}, input.x)', bad('object'), viaInput(['a', { x: 1 }, { y: 2 }]));
  // The first bad element of an array is the one refused; not strict, the call is undefined.
  fails('x = json.remove({"a": 1}, input.x)', bad('boolean'), viaInput([true, null]));
  fails('x = json.remove({"a": 1}, input.x)', bad('null'), viaInput([null, true]));
  assert.deepEqual(run('x = json.remove({"a": 1}, input.x)', viaInput(['a', 1])), []);
  // A bad element of a set of paths, reached through a variable: the set's sorted order decides which is
  // refused first (boolean before number, null before both).
  const inModule = (paths) => ({
    modules: [`package test\np := json.remove({"a": 1}, paths) if { paths := ${paths} }`],
  });
  fails('x = data.test.p', bad('number'), inModule('{"a", 1}'));
  fails('x = data.test.p', bad('boolean'), inModule('{"a", true, 1}'));
  fails('x = data.test.p', bad('null'), inModule('{"a", [1], null}'));
});
