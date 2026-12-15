import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const val = (q, strict = false) => JSON.parse(rego({ query: `x := ${q}`, strict }))[0].bindings.x;
const err = (q) => {
  try { rego({ query: `x := ${q}`, strict: true, input: '"a"' }); } catch (e) { return [e.code, e.message]; }
  return null;
};

test('and/or over sets, empties, composite elements', () => {
  assert.deepEqual(val('{1, 2, 3} & {2, 4}'), [2]);
  assert.deepEqual(val('{1, 2} | {2, 3}'), [1, 2, 3]);
  assert.deepEqual(val('set() & {1}'), []);
  assert.deepEqual(val('set() | set()'), []);
  assert.deepEqual(val('{{1, 2}, [3]} & {{2, 1}, [4]}'), [[1, 2]]);
  assert.deepEqual(val('{1} & {1.0}'), [1]);
  assert.deepEqual(val('{"a", 1, true, null} | {1.0, "b"}'), [null, true, 1, 'a', 'b']);
});

test('intersection/union over a set of sets', () => {
  assert.deepEqual(val('intersection(set())'), []);
  assert.deepEqual(val('union(set())'), []);
  assert.deepEqual(val('intersection({{1, 2, 3}, {2, 3}, {3, 4}})'), [3]);
  assert.deepEqual(val('intersection({set(), {1}})'), []);
  assert.deepEqual(val('union({{1, 2}, set(), {2, 3}})'), [1, 2, 3]);
  assert.deepEqual(val('intersection({{"a", "b"}})'), ['a', 'b']);
});

test('operand errors in OPA words', () => {
  assert.deepEqual(err('input & {1}'), ['eval_type_error', 'and: operand 1 must be set but got string']);
  assert.deepEqual(err('{1} & input'), ['eval_type_error', 'and: operand 2 must be set but got string']);
  assert.deepEqual(err('input | {1}'), ['eval_type_error', 'or: operand 1 must be set but got string']);
  assert.deepEqual(err('{1} | input'), ['eval_type_error', 'or: operand 2 must be set but got string']);
  assert.deepEqual(err('intersection(input)'),
    ['eval_type_error', 'intersection: operand 1 must be set but got string']);
  assert.deepEqual(err('union(input)'), ['eval_type_error', 'union: operand 1 must be set but got string']);
  // A non-set element goes through the same SetOperand check: operand 1, no "set of sets".
  assert.deepEqual(err('intersection({{1}, 2})'),
    ['eval_type_error', 'intersection: operand 1 must be set but got number']);
  assert.deepEqual(err('union({{1}, "a"})'),
    ['eval_type_error', 'union: operand 1 must be set but got string']);
  // Validation continues even when the running intersection is already empty.
  assert.deepEqual(err('intersection({set(), 2})'),
    ['eval_type_error', 'intersection: operand 1 must be set but got number']);
});

test('non-strict builtin error is undefined, not a throw', () => {
  assert.deepEqual(JSON.parse(rego({ query: 'x := intersection({{1}, 2})', strict: false })), []);
});
