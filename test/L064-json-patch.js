// L064-json-patch edge-case tests matching OPA v1.23.0 RFC 6902 + sets + pointer_escape semantics.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function evalPatch(query, extra = {}) {
  const rows = JSON.parse(rego({ query, ...extra }));
  assert.equal(rows.length, 1);
  return rows[0].expressions[0].value;
}

test('json.pointer_escape escapes tilde before slash', () => {
  assert.equal(evalPatch('json.pointer_escape("a/b~c~1")'), 'a~1b~0c~01');
  assert.equal(evalPatch('json.pointer_escape("")'), '');
  assert.throws(
    () => rego({ query: 'json.pointer_escape(input.s)', input: '{"s": 5}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'json.pointer_escape: operand 1 must be string but got number',
  );
});

test('json.patch supports add, remove, replace, move, copy, test on objects and arrays', () => {
  assert.deepEqual(
    evalPatch('json.patch({"a": [1, 2], "b": {"x": 9}}, [{"op": "add", "path": "/a/-", "value": 3}, {"op": "replace", "path": "/a/0", "value": 10}, {"op": "move", "from": "/b/x", "path": "/y"}, {"op": "copy", "from": "/a/1", "path": "/z"}, {"op": "test", "path": "/y", "value": 9}, {"op": "remove", "path": "/b"}])'),
    { a: [10, 2, 3], y: 9, z: 2 },
  );
  assert.deepEqual(evalPatch('json.patch({"a": 1}, [{"op": "replace", "path": "", "value": [1, 2]}])'), [1, 2]);
  assert.deepEqual(evalPatch('json.patch(1, [{"op": "add", "path": [], "value": "ok"}])'), 'ok');
});

test('json.patch supports sets including nested composite mutation', () => {
  assert.deepEqual(
    evalPatch('json.patch({"s": {"a", "b"}}, [{"op": "add", "path": "/s/c", "value": "c"}, {"op": "remove", "path": "/s/a"}])'),
    { s: ['b', 'c'] },
  );
  assert.deepEqual(
    evalPatch('json.patch({[0], "a"}, [{"op": "add", "path": [[0], 1], "value": 1}])'),
    ['a', [0, 1]],
  );
});

test('json.patch enforces strict and non-strict error semantics', () => {
  assert.equal(rego({ query: 'json.patch({"a": 1}, [{"op": "test", "path": "/a", "value": 2}])', strict: false }), '[]');
  assert.throws(
    () => rego({ query: 'json.patch({"a": 1}, [{"op": "test", "path": "/a", "value": 2}])', strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message.includes('value from EditTree != patch value.'),
  );
  assert.throws(
    () => rego({ query: 'json.patch({"a": [1]}, [{"op": "add", "path": "/a/01", "value": 2}])', strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === 'json.patch: leading zeros are not allowed in JSON paths',
  );
  assert.throws(
    () => rego({ query: 'json.patch({"a": 1}, [{"op": "bogus", "path": "/a"}])', strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === "json.patch: unrecognized op: 'bogus'",
  );
  assert.throws(
    () => rego({ query: 'json.patch({"a": 1}, input.ops)', input: '{"ops": "bad"}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'json.patch: operand 2 must be array but got string',
  );
});
