// L014-collections: array, object and set terms (DESIGN.md "The parser"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, data: '{"a":[10,20]}', input: '{"a":1}', ...extra });
const bindings = (query, extra) => JSON.parse(run(query, extra)).map((row) => row.bindings);

test('arrays, objects and sets, empty and nested', () => {
  assert.deepEqual(bindings('x := [1, "a", [2], {"k": true}]'), [{ x: [1, 'a', [2], { k: true }] }]);
  assert.deepEqual(bindings('x := []'), [{ x: [] }]);
  assert.deepEqual(bindings('x := {}'), [{ x: {} }]);
  assert.deepEqual(bindings('x := set()'), [{ x: [] }]);
  assert.deepEqual(bindings('x := {3, 1, 2, 1}'), [{ x: [1, 2, 3] }]);
});

test('a set keeps composite elements, one of each equal element', () => {
  assert.deepEqual(bindings('x := {{1, 2}, {2, 1}, [1], {"a": 1}}'), [{ x: [[1], { a: 1 }, [1, 2]] }]);
  assert.deepEqual(bindings('x := {[], {}, set()}'), [{ x: [[], {}, []] }]);
});

test('any value is an object key; a repeated key keeps the later value', () => {
  assert.deepEqual(bindings('x := {true: 1, null: 2, [1]: 3}'), [{ x: { '[1]': 3, null: 2, true: 1 } }]);
  assert.deepEqual(bindings('x := {"a": 1, "a": 2}'), [{ x: { a: 2 } }]);
  assert.deepEqual(bindings('x := {[1, 2]: 3}[[1, 2]]'), [{ x: 3 }]);
});

test('elements are evaluated, each combination a row', () => {
  assert.deepEqual(bindings('x := [input.a, data.a[_]]'), [{ x: [1, 10] }, { x: [1, 20] }]);
  assert.deepEqual(bindings('x := [input.zzz]'), []);
  assert.deepEqual(bindings('x := {data.a[_]}'), [{ x: [10] }, { x: [20] }]);
});

test('a trailing comma stands; a missing comma or a mixed brace is a parse error', () => {
  assert.deepEqual(bindings('x := [1, 2,]'), [{ x: [1, 2] }]);
  assert.deepEqual(bindings('x := {"a": 1,}'), [{ x: { a: 1 } }]);
  for (const query of ['x := [1 2]', 'x := {1: 2, 3}', 'x := {1, 2: 3}', 'x := [,]']) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error');
  }
});

test('set and object terms evaluate in term order: the element that sorts first stands', () => {
  assert.deepEqual(bindings('x := 1; y := {x, 1.0}'), [{ x: 1, y: [1.0] }]);
  assert.deepEqual(bindings('y := {data.a[0], 10.0}'), [{ y: [10.0] }]);
  assert.deepEqual(bindings('x := [1]; y := {[1.0], x}'), [{ x: [1], y: [[1]] }]);
  assert.deepEqual(bindings('x := 1; y := {x: "a", 1.0: "b"}'), [{ x: 1, y: { '1.0': 'a' } }]);
  assert.deepEqual(bindings('y := {data.a[0]: "a", 10.0: "b"}'), [{ y: { '10.0': 'a' } }]);
});

test('a call in an element stands before a ref there', () => {
  const data = { data: '{"b":2.0}' };
  assert.deepEqual(bindings('x := {data.b, count([1, 2])}', data), [{ x: [2] }]);
  assert.deepEqual(bindings('x := {data.b: "a", count([1, 2]): "b"}', data), [{ x: { 2: 'a' } }]);
  assert.deepEqual(bindings('x := {[count([1, 2])], [data.b]}', data), [{ x: [[2]] }]);
  assert.deepEqual(bindings('y := 2.0; x := {count([1, 2]): "a", y: "b"}'), [{ x: { '2.0': 'a' }, y: 2.0 }]);
});

test('equal terms are one element or entry before anything runs', () => {
  assert.deepEqual(bindings('x := {1.0: input.zzz, 1: 2}'), [{ x: { '1.0': 2 } }]);
  assert.deepEqual(bindings('x := {1: 2, 1.0: input.zzz}'), []);
  assert.deepEqual(bindings('x := {data.b: input.zzz, data.b: 2}', { data: '{"b":2.0}' }), [{ x: { '2.0': 2 } }]);
  assert.equal(bindings('x := {data.a[_], data.a[_]}').length, 4);
});

test('a builtin error in an element is set aside; strict, it is the answer', () => {
  assert.deepEqual(bindings('x := {input.zzz, 1/0}'), []);
  assert.deepEqual(bindings('x := [1/0]'), []);
  assert.throws(
    () => run('x := {input.zzz, 1/0}', { strict: true }),
    (err) => err.code === 'eval_builtin_error',
  );
});
