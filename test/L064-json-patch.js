// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included) and json.pointer_escape. Expected
// outcomes are OPA v1.23.0's: operations apply in order and the first that does not apply fails the call; a path
// is a JSON Pointer string ("" the root, one leading "/" dropped, `~1`/`~0` unescaped) or an array of segments
// matched by value against object keys and set elements, a number segment indexing an array.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings.x);
const patch = (doc, ops, opts) => run(`x = json.patch(${doc}, ${ops})`, opts);
const holds = (query) => assert.deepEqual(run(`x = (${query})`), [true]);
const fails = (query, code, message, opts = {}) => {
  assert.throws(() => run(query, { strict: true, ...opts }), (err) => {
    assert.equal(err.code, code);
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
};
const undefinedCall = (doc, ops) => assert.deepEqual(patch(doc, ops), []);

test('add, remove, replace on objects and arrays (RFC 6902 appendix A)', () => {
  assert.deepEqual(patch('{"foo": "bar"}', '[{"op": "add", "path": "/baz", "value": "qux"}]'), [{ baz: 'qux', foo: 'bar' }]);
  assert.deepEqual(patch('{"foo": ["bar", "baz"]}', '[{"op": "add", "path": "/foo/1", "value": "qux"}]'), [{ foo: ['bar', 'qux', 'baz'] }]);
  assert.deepEqual(patch('{"baz": "qux", "foo": "bar"}', '[{"op": "remove", "path": "/baz"}]'), [{ foo: 'bar' }]);
  assert.deepEqual(patch('{"foo": ["bar", "qux", "baz"]}', '[{"op": "remove", "path": "/foo/1"}]'), [{ foo: ['bar', 'baz'] }]);
  assert.deepEqual(patch('{"baz": "qux"}', '[{"op": "replace", "path": "/baz", "value": "boo"}]'), [{ baz: 'boo' }]);
  assert.deepEqual(patch('{"foo": "bar"}', '[{"op": "add", "path": "/child", "value": {"grandchild": {}}}]'), [{ child: { grandchild: {} }, foo: 'bar' }]);
  assert.deepEqual(patch('{"foo": "bar"}', '[{"op": "add", "path": "/baz", "value": "qux", "xyz": 123}]'), [{ baz: 'qux', foo: 'bar' }]);
  assert.deepEqual(patch('{"foo": ["bar"]}', '[{"op": "add", "path": "/foo/-", "value": ["abc", "def"]}]'), [{ foo: ['bar', ['abc', 'def']] }]);
  assert.deepEqual(patch('{"a": 1}', '[{"op": "add", "path": "/a", "value": 2}]'), [{ a: 2 }]);
  assert.deepEqual(patch('[1, 2]', '[{"op": "add", "path": "/2", "value": 3}, {"op": "add", "path": "/-", "value": 4}]'), [[1, 2, 3, 4]]);
  assert.deepEqual(patch('{"a": 1}', '[]'), [{ a: 1 }]);
});

test('move, copy and test', () => {
  const doc = '{"foo": {"bar": "baz", "waldo": "fred"}, "qux": {"corge": "grault"}}';
  assert.deepEqual(patch(doc, '[{"op": "move", "from": "/foo/waldo", "path": "/qux/thud"}]'),
    [{ foo: { bar: 'baz' }, qux: { corge: 'grault', thud: 'fred' } }]);
  assert.deepEqual(patch('{"foo": ["all", "grass", "cows", "eat"]}', '[{"op": "move", "from": "/foo/1", "path": "/foo/3"}]'),
    [{ foo: ['all', 'cows', 'eat', 'grass'] }]);
  assert.deepEqual(patch('{"a": {"b": 1}}', '[{"op": "copy", "from": "/a", "path": "/c"}]'), [{ a: { b: 1 }, c: { b: 1 } }]);
  assert.deepEqual(patch('{"baz": "qux", "foo": ["a", 2, "c"]}',
    '[{"op": "test", "path": "/baz", "value": "qux"}, {"op": "test", "path": "/foo/1", "value": 2}]'),
    [{ baz: 'qux', foo: ['a', 2, 'c'] }]);
  undefinedCall('{"baz": "qux"}', '[{"op": "test", "path": "/baz", "value": "bar"}]');
  undefinedCall('{"a": 1}', '[{"op": "test", "path": "/a", "value": "1"}]');
  assert.deepEqual(patch('{"a": 1}', '[{"op": "test", "path": "/a", "value": 1.0}]'), [{ a: 1 }]);
  undefinedCall('{"a": {"b": 1}}', '[{"op": "move", "from": "/a", "path": "/a/b/c"}]');
  undefinedCall('{"a": 1}', '[{"op": "move", "from": "/zzz", "path": "/b"}]');
  undefinedCall('{"a": 1}', '[{"op": "copy", "from": "/zzz", "path": "/b"}]');
});

test('paths: root, empty key, escapes, no leading slash, array segments', () => {
  assert.deepEqual(patch('{"a": 1}', '[{"op": "replace", "path": "", "value": [1]}]'), [[1]]);
  assert.deepEqual(patch('{"a": 1}', '[{"op": "add", "path": "", "value": null}]'), [null]);
  assert.deepEqual(patch('{"": 1, "a": 2}', '[{"op": "test", "path": "/", "value": 1}]'), [{ '': 1, a: 2 }]);
  assert.deepEqual(patch('{"/": 9}', '[{"op": "replace", "path": "/~1", "value": 10}]'), [{ '/': 10 }]);
  assert.deepEqual(patch('{"a/b": 1}', '[{"op": "replace", "path": "/a~1b", "value": 2}]'), [{ 'a/b': 2 }]);
  assert.deepEqual(patch('{"~1": 1}', '[{"op": "replace", "path": "/~01", "value": 2}]'), [{ '~1': 2 }]);
  assert.deepEqual(patch('{"foo": {"bar": 1}}', '[{"op": "replace", "path": "foo/bar", "value": 2}]'), [{ foo: { bar: 2 } }]);
  holds('json.patch({[1, 2]: "foo"}, [{"op": "replace", "path": [[1, 2]], "value": "bar"}]) == {[1, 2]: "bar"}');
  holds('json.patch({1: "one"}, [{"op": "add", "path": [true], "value": "t"}]) == {1: "one", true: "t"}');
  assert.deepEqual(patch('[[1], [2]]', '[{"op": "add", "path": [0, 1], "value": 9}]'), [[[1, 9], [2]]]);
  assert.deepEqual(patch('{"a": [1, 2]}', '[{"op": "remove", "path": ["a", 0]}]'), [{ a: [2] }]);
});

test('sets: add needs segment equal to value, remove and move by element, nested edits', () => {
  holds('json.patch({"foo": {"a", "b", "c"}}, [{"op": "remove", "path": "foo/b"}]) == {"foo": {"a", "c"}}');
  holds('json.patch({"foo": {"a", "b", "c"}}, [{"op": "add", "path": "foo/d", "value": "d"}]) == {"foo": {"a", "b", "c", "d"}}');
  holds('json.patch({"foo": {"a", "b"}, "bar": {"c", "d"}}, [{"op": "move", "from": "foo/a", "path": "bar/a"}]) == {"foo": {"b"}, "bar": {"a", "c", "d"}}');
  holds('json.patch({[1]}, [{"op": "add", "path": [[1], 1], "value": 2}]) == {[1, 2]}');
  holds('json.patch({"s": {1, 2}}, [{"op": "add", "path": ["s", 2], "value": 2}]) == {"s": {1, 2}}');
  holds('json.patch({"s": {"a", "b"}}, [{"op": "replace", "path": "s/a", "value": "z"}]) == {"s": {"b", "z"}}');
  holds('json.patch({"s": {"a"}}, [{"op": "test", "path": "s/a", "value": "a"}]) == {"s": {"a"}}');
  undefinedCall('{"foo": {"a", "b", "c"}}', '[{"op": "add", "path": "foo/d", "value": "e"}]');
  undefinedCall('{"s": {"a"}}', '[{"op": "remove", "path": "s/b"}]');
  undefinedCall('{"s": {"a"}}', '[{"op": "replace", "path": "s/b", "value": "b"}]');
});

test('operations that do not apply fail the whole call', () => {
  undefinedCall('{"q": {"bar": 2}}', '[{"op": "add", "path": "/a/b", "value": 1}]');
  undefinedCall('{"foo": "bar"}', '[{"op": "add", "path": "/baz/bat", "value": "qux"}]');
  undefinedCall('[1, 2, 3]', '[{"op": "add", "path": "1.2", "value": "foo"}]');
  undefinedCall('[1, 2]', '[{"op": "add", "path": "/3", "value": 3}]');
  undefinedCall('[1, 2]', '[{"op": "remove", "path": "/2"}]');
  undefinedCall('[1, 2]', '[{"op": "remove", "path": "/-"}]');
  undefinedCall('{"a": 1}', '[{"op": "remove", "path": "/b"}]');
  undefinedCall('{"a": 1}', '[{"op": "replace", "path": "/b", "value": 2}]');
  undefinedCall('{"a": 1}', '[{"op": "remove", "path": ""}]');
  undefinedCall('{"a": 1}', '[{"op": "add", "path": "/a/b", "value": 2}]');
  undefinedCall('{"a": 1}', '[{"op": "bogus", "path": "/a"}]');
  undefinedCall('{"a": 1}', '[{"op": "replace", "path": "/a"}]');
  undefinedCall('{"a": 1}', '[{"path": "/a", "value": 2}]');
  undefinedCall('{"a": 1}', '[{"op": "add", "value": 2}]');
  undefinedCall('{"a": 1}', '[{"op": "move", "path": "/b"}]');
  undefinedCall('{"a": 1}', '[{"op": "add", "path": 1, "value": 2}]');
  // A later failing operation discards the earlier ones.
  undefinedCall('{"a": 1}', '[{"op": "add", "path": "/b", "value": 2}, {"op": "remove", "path": "/zzz"}]');
});

test('operand errors are eval_type_error in OPA words', () => {
  // Through input, so the type checker (L035) does not refuse the literals at compile time instead.
  const via = (v) => ({ input: JSON.stringify({ v }) });
  fails('x = json.patch({}, input.v)', 'eval_type_error', 'json.patch: operand 2 must be array but got object', via({}));
  fails('x = json.patch({}, input.v)', 'eval_type_error', 'json.patch: operand 2 must be array but got string', via('x'));
  fails('x = json.patch({}, input.v)', 'eval_type_error',
    'json.patch: operand 2 must be array of objects but got array containing number', via([1]));
  fails('x = json.pointer_escape(input.v)', 'eval_type_error',
    'json.pointer_escape: operand 1 must be string but got number', via(1));
  fails('x = json.patch({"a": 1}, [{"op": "remove", "path": "/b"}])', 'eval_builtin_error',
    'json.patch: remove operation does not apply: doc is missing path: /b: missing value');
});

test('json.pointer_escape', () => {
  assert.deepEqual(run('x = json.pointer_escape("")'), ['']);
  assert.deepEqual(run('x = json.pointer_escape("abc")'), ['abc']);
  assert.deepEqual(run('x = json.pointer_escape("a/b")'), ['a~1b']);
  assert.deepEqual(run('x = json.pointer_escape("a~b")'), ['a~0b']);
  assert.deepEqual(run('x = json.pointer_escape("~/")'), ['~0~1']);
  assert.deepEqual(run('x = json.pointer_escape("~1")'), ['~01']);
  holds('json.patch({}, [{"op": "add", "path": "/a~1b~0c", "value": 1}]) == {"a/b~c": 1}');
});
