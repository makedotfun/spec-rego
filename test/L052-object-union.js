// L052-object-union: recursive merge, right wins, arrays/sets replaced.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const run = (q, opts = {}) => JSON.parse(rego({ query: q, ...opts })).map((r) => r.bindings.x);
const union = (a, b, opts) => run(`x = object.union(${a}, ${b})`, opts);
const unionN = (xs, opts) => run(`x = object.union_n(${xs})`, opts);

test('basic and nested merge', () => {
  assert.deepEqual(union('{}', '{}'), [{}]);
  assert.deepEqual(union('{"a":1}', '{"b":2}'), [{ a: 1, b: 2 }]);
  assert.deepEqual(union('{"a":{"b":1,"c":2}}', '{"a":{"b":9,"d":3}}'), [{ a: { b: 9, c: 2, d: 3 } }]);
  assert.deepEqual(union('{"a":1}', '{"a":{"b":2}}'), [{ a: { b: 2 } }]);
  assert.deepEqual(union('{"a":{"b":2}}', '{"a":1}'), [{ a: 1 }]);
  assert.deepEqual(union('{"a":[1,2]}', '{"a":[3]}'), [{ a: [3] }]);
  assert.deepEqual(run('x = object.union({"a":{1,2}}, {"a":{3}}) == {"a":{3}}'), [true]);
  assert.deepEqual(union('{1:{"x":1}}', '{1:{"y":2}}'), [{ 1: { x: 1, y: 2 } }]);
});

test('union_n folds left to right', () => {
  assert.deepEqual(unionN('[]'), [{}]);
  assert.deepEqual(unionN('[{}]'), [{}]);
  assert.deepEqual(unionN('[{"a":{"x":1}},{"a":{"y":2}},{"a":3}]'), [{ a: 3 }]);
  assert.deepEqual(unionN('[{"foo":"bar"},{"foo":"baz"}]'), [{ foo: 'baz' }]);
});

test('type errors strict, undefined otherwise', () => {
  assert.deepEqual(run('x = object.union(input, {})', { input: '[1]' }), []);
  assert.deepEqual(run('x = object.union({}, input)', { input: '"s"' }), []);
  assert.deepEqual(run('x = object.union_n(input)', { input: '{}' }), []);
  assert.deepEqual(run('x = object.union_n(input)', { input: '[{}, "baz"]' }), []);
  for (const [q, input, msg] of [
    ['x = object.union(input, {})', '[1]', 'object.union: operand 1 must be object but got array'],
    ['x = object.union({}, input)', '[1]', 'object.union: operand 2 must be object but got array'],
    ['x = object.union_n(input)', '{}', 'object.union_n: operand 1 must be array but got object'],
    ['x = object.union_n(input)', '[{}, "s"]', 'object.union_n: operand 1 must be array of objects but got array containing string'],
  ]) {
    assert.throws(() => run(q, { strict: true, input }), (e) => e.code === 'eval_type_error' && e.message === msg);
  }
});
