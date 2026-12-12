// L052-object-union: object.union, object.union_n (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// the recursive merge where b wins every conflict that is not object against object, union_n folding left to
// right, and eval_type_error in OPA's words for a wrong operand (strict) or an undefined call (not strict).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, input) => {
  const rows = JSON.parse(rego({ query, input }));
  assert.equal(rows.length, 1, query);
  return rows[0].bindings.x;
};
const union = (a, b) => value(`x := object.union(${a}, ${b})`);
const unionN = (arr) => value(`x := object.union_n(${arr})`);

function strictError(query, input, message) {
  assert.throws(() => rego({ query, input, strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
    return true;
  });
}

test('union: disjoint, shared and nested keys', () => {
  assert.deepEqual(union('{}', '{}'), {});
  assert.deepEqual(union('{"a": 1}', '{}'), { a: 1 });
  assert.deepEqual(union('{}', '{"a": 1}'), { a: 1 });
  assert.deepEqual(union('{"a": 1}', '{"b": 2}'), { a: 1, b: 2 });
  assert.deepEqual(union('{"a": 1}', '{"a": 2}'), { a: 2 });
  assert.deepEqual(
    union('{"a": {"b": {"c": 1, "d": 2}}, "e": 1}', '{"a": {"b": {"c": 9}, "f": 3}, "e": 2}'),
    { a: { b: { c: 9, d: 2 }, f: 3 }, e: 2 },
  );
  assert.deepEqual(union('{"a": {"b": 1}}', '{"a": {"b": 1}}'), { a: { b: 1 } });
});

test('union: a conflict that is not object against object takes b whole', () => {
  assert.deepEqual(union('{"a": {"b": 1}}', '{"a": 2}'), { a: 2 });
  assert.deepEqual(union('{"a": 1}', '{"a": {"b": 2}}'), { a: { b: 2 } });
  assert.deepEqual(union('{"a": {"b": 1}}', '{"a": null}'), { a: null });
  assert.deepEqual(union('{"a": null}', '{"a": {"b": 1}}'), { a: { b: 1 } });
  assert.deepEqual(union('{"a": [1, 2]}', '{"a": {"b": 1}}'), { a: { b: 1 } });
  assert.deepEqual(union('{"a": {"b": 1}}', '{"a": [1, 2]}'), { a: [1, 2] });
  // A set is replaced, never merged: {1, 2} prints as [1, 2], {2, 3} as [2, 3], not [1, 2, 3].
  assert.deepEqual(union('{"a": {1, 2}}', '{"a": {2, 3}}'), { a: [2, 3] });
  assert.deepEqual(union('{"a": {1, 2}}', '{"a": {"b": 1}}'), { a: { b: 1 } });
  assert.deepEqual(union('{"a": {"b": 1}}', '{"a": {1, 2}}'), { a: [1, 2] });
  assert.deepEqual(union('{"a": "x"}', '{"a": true}'), { a: true });
});

test('union: non-string keys, and of two equal keys a spelling stands', () => {
  assert.deepEqual(union('{1: "a"}', '{2: "b"}'), { 1: 'a', 2: 'b' });
  assert.deepEqual(union('{1: "a"}', '{1.0: "b"}'), { 1: 'b' });
  assert.deepEqual(union('{1.0: "a"}', '{1: "b"}'), { '1.0': 'b' });
  assert.deepEqual(union('{"k": {1: "a"}}', '{"k": {1.0: "b"}}'), { k: { 1: 'b' } });
  assert.deepEqual(union('{true: 1, null: 2}', '{true: 3, false: 4}'), { true: 3, false: 4, null: 2 });
  assert.deepEqual(union('{[1, 2]: "a"}', '{[1, 2]: "b", [3]: "c"}'), { '[1,2]': 'b', '[3]': 'c' });
  assert.deepEqual(union('{{"k": 1}: "a"}', '{{"k": 1}: {"n": 2}}'), { '{"k":1}': { n: 2 } });
  assert.deepEqual(union('{{1, 2}: "a"}', '{{2, 1}: "b"}'), { '[1,2]': 'b' });
  assert.deepEqual(union('{set(): "a"}', '{set(): "b"}'), { '[]': 'b' });
  // An object under a non-string key still merges recursively.
  assert.deepEqual(union('{1: {"a": 1}}', '{1: {"b": 2}}'), { 1: { a: 1, b: 2 } });
});

test('union_n: folds left to right, later wins', () => {
  assert.deepEqual(unionN('[]'), {});
  assert.deepEqual(unionN('[{}]'), {});
  assert.deepEqual(unionN('[{"a": 1}]'), { a: 1 });
  assert.deepEqual(unionN('[{"a": 1}, {"b": 2}, {"a": 3}]'), { a: 3, b: 2 });
  assert.deepEqual(
    unionN('[{"a": {"x": 1}}, {"a": {"y": 2}}, {"a": {"x": 9, "z": 3}}]'),
    { a: { x: 9, y: 2, z: 3 } },
  );
  assert.deepEqual(unionN('[{"a": {"x": 1}}, {"a": 5}, {"a": {"y": 2}}]'), { a: { y: 2 } });
  assert.deepEqual(value('x := object.union_n(input)', '[{"a": 1}, {"a": 2}]'), { a: 2 });
});

test('arguments are not changed', () => {
  const rows = JSON.parse(rego({
    query: 'a := {"x": {"y": 1}}; b := object.union(a, {"x": {"z": 2}}); a == {"x": {"y": 1}}',
  }));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].bindings.b, { x: { y: 1, z: 2 } });
  const input = '{"a": {"x": {"y": 1}}, "b": {"x": {"z": 2}}}';
  assert.deepEqual(value('x := object.union(input.a, input.b)', input), { x: { y: 1, z: 2 } });
  assert.deepEqual(value('x := input.a', input), { x: { y: 1 } });
});

test('strict: wrong operand types are eval_type_error in OPA words', () => {
  // Wrong-typed values arrive through input or a variable: a literal of the wrong type is the type checker's
  // compile error, as in OPA, and never reaches the builtin.
  strictError('x := object.union(input, {})', '1', 'object.union: operand 1 must be object but got number');
  strictError('x := object.union({}, input)', '"s"', 'object.union: operand 2 must be object but got string');
  strictError('x := object.union(input, {})', '[1]', 'object.union: operand 1 must be object but got array');
  strictError('s := {1, 2}; x := object.union({}, s)', undefined, 'object.union: operand 2 must be object but got set');
  strictError('x := object.union(input, {})', 'null', 'object.union: operand 1 must be object but got null');
  strictError('x := object.union({}, input)', 'true', 'object.union: operand 2 must be object but got boolean');
  strictError('x := object.union_n(input)', '"s"', 'object.union_n: operand 1 must be array but got string');
  strictError('x := object.union_n(input)', '{}', 'object.union_n: operand 1 must be array but got object');
  strictError('s := {{"a": 1}}; x := object.union_n(s)', undefined, 'object.union_n: operand 1 must be array but got set');
  strictError(
    'x := object.union_n(input)',
    '[{"foo": 1}, {"bar": 2}, "baz"]',
    'object.union_n: operand 1 must be array of objects but got array containing string',
  );
  strictError(
    'x := object.union_n([input])',
    '[1]',
    'object.union_n: operand 1 must be array of objects but got array containing array',
  );
  strictError(
    's := {1, 2}; x := object.union_n([s])',
    undefined,
    'object.union_n: operand 1 must be array of objects but got array containing set',
  );
  strictError(
    'x := object.union_n([input])',
    'null',
    'object.union_n: operand 1 must be array of objects but got array containing null',
  );
  // The first bad element is the one reported.
  strictError(
    'x := object.union_n(input)',
    '[1, "s"]',
    'object.union_n: operand 1 must be array of objects but got array containing number',
  );
});

test('not strict: a wrong operand leaves the call undefined', () => {
  assert.equal(rego({ query: 'x := object.union(input, {})', input: '1' }), '[]');
  assert.equal(rego({ query: 'x := object.union({}, input)', input: '[]' }), '[]');
  assert.equal(rego({ query: 'x := object.union_n(input)', input: '"s"' }), '[]');
  assert.equal(rego({ query: 'x := object.union_n(input)', input: '[{}, 1]' }), '[]');
  assert.equal(rego({ query: 'x := object.union(input.a, {})', input: '{"a": [1, 2, 3]}' }), '[]');
});

test('deeply nested documents merge without call-stack growth', () => {
  const nest = (depth, leaf) => '{"a":'.repeat(depth) + leaf + '}'.repeat(depth);
  const depth = 5000;
  const input = `{"a":${nest(depth, '{"v":1}')},"b":${nest(depth, '{"w":2}')},"c":${nest(depth, '{"v":1,"w":2}')}}`;
  const rows = JSON.parse(rego({ query: 'object.union(input.a, input.b) == input.c', input }));
  assert.equal(rows[0].expressions[0].value, true);
  const rowsN = JSON.parse(rego({ query: 'object.union_n([input.a, input.b]) == input.c', input }));
  assert.equal(rowsN[0].expressions[0].value, true);
});
