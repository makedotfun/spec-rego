// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included), json.pointer_escape.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ modules: [], query, ...extra });
const value = (expr) => JSON.parse(run(`x := ${expr}`))[0]?.bindings.x;
const patch = (doc, ops) => value(`json.patch(${doc}, ${ops})`);
const op = (fields) => `[{${fields}}]`;

function strictError(query, code, message, extra = {}) {
  assert.throws(
    () => run(query, { strict: true, ...extra }),
    (err) => err.code === code && err.message === message,
  );
}

test('object and array operations, applied in order', () => {
  assert.deepEqual(patch('{"foo": "bar"}', op('"op": "add", "path": "/baz", "value": "qux"')),
    { baz: 'qux', foo: 'bar' });
  assert.deepEqual(patch('{"foo": "bar", "baz": "qux"}', op('"op": "add", "path": "/baz", "value": 1')),
    { baz: 1, foo: 'bar' });
  assert.deepEqual(patch('{"foo": ["bar", "baz"]}', op('"op": "add", "path": "/foo/1", "value": "qux"')),
    { foo: ['bar', 'qux', 'baz'] });
  assert.deepEqual(patch('["bar"]', op('"op": "add", "path": "/-", "value": ["abc"]')), ['bar', ['abc']]);
  assert.deepEqual(patch('["bar"]', op('"op": "add", "path": "/1", "value": "baz"')), ['bar', 'baz']);
  assert.deepEqual(patch('{"a": 1, "b": 2}', op('"op": "remove", "path": "/a"')), { b: 2 });
  assert.deepEqual(patch('[1, 2, 3]', '[{"op": "remove", "path": "/0"}, {"op": "remove", "path": "/0"}]'), [3]);
  assert.deepEqual(patch('{"a": {"b": 1}}', op('"op": "replace", "path": "/a/b", "value": [2]')), { a: { b: [2] } });
  assert.deepEqual(patch('{"foo": {"waldo": "fred"}, "qux": {}}',
    op('"op": "move", "from": "/foo/waldo", "path": "/qux/thud"')), { foo: {}, qux: { thud: 'fred' } });
  assert.deepEqual(patch('{"foo": ["all", "grass", "cows", "eat"]}',
    op('"op": "move", "from": "/foo/1", "path": "/foo/3"')), { foo: ['all', 'cows', 'eat', 'grass'] });
  assert.deepEqual(patch('{"a": [1]}', op('"op": "copy", "from": "/a", "path": "/b"')), { a: [1], b: [1] });
  assert.deepEqual(patch('{"a": 1}', op('"op": "test", "path": "/a", "value": 1.0')), { a: 1 });
  assert.deepEqual(patch('{"a": 1}', '[]'), { a: 1 });
  // Extra members are ignored, and a null value is a value.
  assert.deepEqual(patch('{}', op('"op": "add", "path": "/a", "value": null, "xyz": 123')), { a: null });
});

test('paths: root, empty key, no leading slash, escapes, array tokens', () => {
  assert.equal(patch('"foo"', op('"op": "replace", "path": "", "value": "bar"')), 'bar');
  assert.deepEqual(patch('{"foo": 1}', op('"op": "add", "path": "", "value": []')), []);
  assert.deepEqual(patch('{"foo": 1}', op('"op": "test", "path": "", "value": {"foo": 1}')), { foo: 1 });
  assert.deepEqual(patch('{}', op('"op": "add", "path": "/", "value": 1')), { '': 1 });
  assert.deepEqual(patch('{"foo": {"bar": 1}}', op('"op": "remove", "path": "foo/bar"')), { foo: {} });
  assert.deepEqual(patch('{"/": 9, "~1": 10}', op('"op": "test", "path": "/~01", "value": 10')),
    { '/': 9, '~1': 10 });
  assert.deepEqual(patch('{"a/b": {"c~d": 1}}', op('"op": "replace", "path": "/a~1b/c~0d", "value": 2')),
    { 'a/b': { 'c~d': 2 } });
  // An array path's tokens are values: a numeric key, a boolean key, an array index.
  assert.deepEqual(patch('{1: "a", true: "b"}', op('"op": "remove", "path": [true]')), { 1: 'a' });
  assert.deepEqual(patch('[[1, 2]]', op('"op": "add", "path": [0, 2], "value": 3')), [[1, 2, 3]]);
  // A string segment stays a string against an object, even a numeric one.
  assert.deepEqual(patch('{}', op('"op": "add", "path": "/0", "value": "bar"')), { 0: 'bar' });
  assert.equal(patch('{1: "num", "1": "str"}', op('"op": "test", "path": "/1", "value": "str"'))['1'], 'str');
});

test('sets: the token is the element', () => {
  assert.deepEqual(patch('{"foo": {"a", "b", "c"}}', op('"op": "remove", "path": "foo/b"')), { foo: ['a', 'c'] });
  assert.deepEqual(patch('{"foo": {"a", "b"}}', op('"op": "add", "path": "foo/c", "value": "c"')),
    { foo: ['a', 'b', 'c'] });
  assert.deepEqual(patch('{"foo": {"a", "b"}}', op('"op": "add", "path": "foo/a", "value": "a"')),
    { foo: ['a', 'b'] });
  assert.deepEqual(patch('{"foo": {"a", "b"}}', op('"op": "replace", "path": "foo/a", "value": "z"')),
    { foo: ['b', 'z'] });
  assert.deepEqual(patch('{"foo": {"a", "b"}}', op('"op": "test", "path": "foo/a", "value": "a"')),
    { foo: ['a', 'b'] });
  assert.deepEqual(patch('{"foo": {"a", "b"}, "bar": {"c"}}',
    op('"op": "move", "from": "foo/a", "path": "bar/a"')), { bar: ['a', 'c'], foo: ['b'] });
  assert.deepEqual(patch('{[1]}', op('"op": "add", "path": [[1], 1], "value": 2')), [[1, 2]]);
  assert.deepEqual(patch('{{"k": 1}}', op('"op": "replace", "path": [{"k": 1}, "k"], "value": 2')), [{ k: 2 }]);
  // Add to a set needs the value to be the element the path names.
  assert.equal(patch('{"foo": {"a"}}', op('"op": "add", "path": "foo/d", "value": "e"')), undefined);
  assert.equal(patch('{"foo": {"a"}}', op('"op": "remove", "path": "foo/b"')), undefined);
});

test('failures are undefined, and strict errors in OPA words', () => {
  const bad = [
    ['{"q": {"bar": 2}}', op('"op": "add", "path": "/a/b", "value": 1')], // missing intermediate
    ['{"foo": "bar"}', op('"op": "remove", "path": "/baz"')],
    ['{"foo": "bar"}', op('"op": "replace", "path": "/baz", "value": 1')],
    ['{"foo": "bar"}', op('"op": "test", "path": "/foo", "value": "baz"')],
    ['[1, 2]', op('"op": "add", "path": "/3", "value": 3')], // past the end
    ['[1, 2]', op('"op": "add", "path": "/-1", "value": 3')],
    ['[1, 2]', op('"op": "add", "path": "/01", "value": 3')], // leading zero
    ['[1, 2]', op('"op": "add", "path": "/1e0", "value": 3')],
    ['[1, 2, 3]', op('"op": "add", "path": "1.2", "value": "foo"')],
    ['[1, 2]', op('"op": "remove", "path": "/-"')],
    ['[1, 2]', op('"op": "remove", "path": "/2"')],
    ['"scalar"', op('"op": "add", "path": "/a", "value": 1')],
    ['{"a": {"b": 1}}', op('"op": "move", "from": "/a", "path": "/a/c"')], // into its own child
    ['{"a": 1}', op('"op": "copy", "from": "/b", "path": "/c"')],
    ['{"a": 1}', op('"op": "remove", "path": ""')], // the whole document
  ];
  for (const [doc, ops] of bad) assert.equal(patch(doc, ops), undefined, `${doc} ${ops}`);

  strictError('x := json.patch({}, input.x)', 'eval_type_error',
    'json.patch: operand 2 must be array but got string', { input: '{"x": "nope"}' });
  strictError('x := json.patch({}, input.x)', 'eval_type_error',
    'json.patch: operand 2 must be array of objects but got array containing number', { input: '{"x": [1]}' });
  strictError('x := json.patch({}, [{"path": "/a", "value": 1}])', 'eval_builtin_error',
    "json.patch: missing 'op' field");
  strictError('x := json.patch({}, [{"op": "add", "value": 1}])', 'eval_builtin_error',
    "json.patch: missing 'path' field");
  strictError('x := json.patch({}, [{"op": "add", "path": null, "value": 1}])', 'eval_builtin_error',
    "json.patch: 'path' must be a string or an array");
  strictError('x := json.patch([1], [{"op": "add", "path": "/-"}])', 'eval_builtin_error',
    "json.patch: missing 'value' field");
  strictError('x := json.patch([1], [{"op": "copy", "path": "/-"}])', 'eval_builtin_error',
    "json.patch: missing 'from' field");
  strictError('x := json.patch({"a": 1}, [{"op": "spam", "path": "/a", "value": 1}])', 'eval_builtin_error',
    'json.patch: unknown op: spam');
  strictError('x := json.patch({"a": 1}, [{"op": "test", "path": "/a", "value": 2}])', 'eval_builtin_error',
    'json.patch: test operation failed');
});

test('a failed patch changes nothing, and the document is not mutated', () => {
  const modules = ['package test\ndoc := {"a": [1]}\n'
    + 'p := json.patch(doc, [{"op": "add", "path": "/a/-", "value": 2}])'];
  assert.equal(run('x := data.test.p; y := data.test.doc', { modules }),
    '[{"bindings":{"x":{"a":[1,2]},"y":{"a":[1]}},"expressions":['
    + '{"text":"x := data.test.p","value":true},{"text":"y := data.test.doc","value":true}]}]');
  assert.equal(patch('{"a": 1}',
    '[{"op": "add", "path": "/b", "value": 2}, {"op": "remove", "path": "/nope"}]'), undefined);
});

test('json.pointer_escape', () => {
  assert.equal(value('json.pointer_escape("")'), '');
  assert.equal(value('json.pointer_escape("abc")'), 'abc');
  assert.equal(value('json.pointer_escape("a/b")'), 'a~1b');
  assert.equal(value('json.pointer_escape("a~b")'), 'a~0b');
  assert.equal(value('json.pointer_escape("~/")'), '~0~1');
  assert.equal(value('json.pointer_escape("~1")'), '~01');
  assert.equal(value('json.pointer_escape("é/日本")'), 'é~1日本');
  // Round trip: the escaped token addresses the literal key.
  assert.deepEqual(patch('{}', op('"op": "add", "path": "/a~1b~0c", "value": 1')), { 'a/b~c': 1 });
  strictError('x := json.pointer_escape(input.x)', 'eval_type_error',
    'json.pointer_escape: operand 1 must be string but got number', { input: '{"x": 1}' });
});
