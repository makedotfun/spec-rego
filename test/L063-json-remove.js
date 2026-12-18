import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function removed(source, paths) {
  const query = `json.remove(${source}, ${paths})`;
  return JSON.parse(rego({ query }))[0].expressions[0].value;
}

test('remove addresses the original indices and compacts once', () => {
  const paths = '["a/0", "a/0", "a/2", "a/3/b", ["a", 1]]';
  assert.deepEqual(removed('{"a":[1,2,3,{"b":4,"c":5}]}', paths), { a: [2, { c: 5 }] });
});

test('neither an empty list nor an empty path removes the document root', () => {
  const src = '{"":1,"a":2}';
  assert.deepEqual(removed(src, 'set()'), { '': 1, a: 2 });
  assert.deepEqual(removed(src, '[[], ""]'), { '': 1, a: 2 });
  assert.deepEqual(removed(src, '["/"]'), { a: 2 });
});

test('a parent takes priority over its descendants regardless of order', () => {
  const src = '{"a":{"b":true,"c":0},"d":false}';
  for (const paths of ['["a/b", "a"]', '["a", "a/b"]', '{["a"], "a/c"}']) {
    assert.deepEqual(removed(src, paths), { d: false });
  }
});

test('set entries match by value, including nested objects', () => {
  const src = '{"s":{1, "1", {"a":2, "b":3}}}';
  const paths = '[["s",1],["s",{"b":3,"a":2},"b"]]';
  assert.deepEqual(removed(src, paths), { s: ['1', { a: 2 }] });
});

test('keep empty containers and ignore non-terminal paths into scalars', () => {
  const src = '{"x":[null, false],"y":{"x":2},"z":{1,2}}';
  const paths = '["x/0/q", "x/1/r", "y/x", ["z",1], ["z",2]]';
  assert.deepEqual(removed(src, paths), { x: [null, false], y: {}, z: [] });
});

test('repeated evaluations leave the source and its containers alone', () => {
  const query = 'x := json.remove(input, ["a/0"]); y := json.remove(input, ["a/1"]); z := input';
  const input = '{"a":[1,2]}';
  const [row] = JSON.parse(rego({ query, input }));
  assert.deepEqual(row.bindings, { x: { a: [2] }, y: { a: [1] }, z: { a: [1, 2] } });
});

test('a wrong dynamic target is checked before its paths', () => {
  const query = 'json.remove(input, input)';
  assert.equal(rego({ query, input: 'false' }), '[]');
  assert.throws(() => rego({ query, input: 'false', strict: true }), {
    code: 'eval_type_error', message: 'json.remove: operand 1 must be object but got boolean',
  });
});

test('an invalid collection differs from an invalid member', () => {
  const query = 'json.remove({}, input)';
  assert.throws(() => rego({ query, input: 'null', strict: true }), {
    code: 'eval_type_error', message: 'json.remove: operand 2 must be one of {set, array} but got null',
  });
  assert.throws(() => rego({ query, input: '[{}]', strict: true }), {
    code: 'eval_type_error',
    message: 'json.remove: operand 2 must be one of {set, array} containing string paths or array of path segments but got object',
  });
});
