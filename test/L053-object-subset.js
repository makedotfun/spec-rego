import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const val = (q, strict = false) => JSON.parse(rego({ query: `x := ${q}`, strict }))[0].bindings.x;
const sub = (a, b) => val(`object.subset(${a}, ${b})`);
const err = (q, input) => {
  try { rego({ query: `x := ${q}`, strict: true, input }); } catch (e) { return [e.code, e.message]; }
  return null;
};

test('objects recurse key by key', () => {
  assert.equal(sub('{"a": 5, "b": 7, "c": 15}', '{"a": 5}'), true);
  assert.equal(sub('{"a": 5}', '{"a": 5, "b": 7}'), false);
  assert.equal(sub('{"a": 5, "b": 7}', '{"a": 5, "b": 10}'), false);
  assert.equal(sub('{"n": {"x": 10, "y": 15, "z": 20}}', '{"n": {"x": 10, "y": 15}}'), true);
  assert.equal(sub('{"n": {"x": 10}}', '{"n": {"x": 10, "y": 15}}'), false);
  assert.equal(sub('{"n": {"s": {1, 2, 3}, "r": [6, 7, 8, 9]}}', '{"n": {"s": {3, 1}, "r": [7, 8]}}'), true);
  assert.equal(sub('{"a": 1}', '{}'), true);
  assert.equal(sub('{}', '{}'), true);
  assert.equal(sub('{}', '{"a": 1}'), false);
  assert.equal(sub('{1: "one", [2]: "two"}', '{1.0: "one"}'), true);
  assert.equal(sub('{"a": [1, 2]}', '{"a": {1}}'), false);
  assert.equal(sub('{"a": {1, 2}}', '{"a": [1]}'), false);
  assert.equal(sub('{"a": 5}', '{"a": {"b": 5}}'), false);
});

test('sets are membership by value, never recursive', () => {
  assert.equal(sub('{1, 2, 3}', '{3, 2}'), true);
  assert.equal(sub('{1, 2, 3}', '{2, 4}'), false);
  assert.equal(sub('{1, 2, {"a", "b", "c"}}', '{2, {"c", "a", "b"}}'), true);
  assert.equal(sub('{1, 2, {"a", "b", "c"}}', '{2, {"a", "b"}}'), false);
  assert.equal(sub('{{"k": 1, "j": 2}}', '{{"k": 1}}'), false);
  assert.equal(sub('set()', 'set()'), true);
  assert.equal(sub('{1}', 'set()'), true);
  assert.equal(sub('set()', '{1}'), false);
});

test('arrays are a contiguous run, in order', () => {
  assert.equal(sub('[1, 2, 3, 4, 5, 6]', '[3, 4, 5]'), true);
  assert.equal(sub('[1, 2, 3, 4, 5, 6]', '[5, 3]'), false);
  assert.equal(sub('[1, 2, 3, 4, 5, 6]', '[2, 4]'), false);
  assert.equal(sub('[1, 1, 2]', '[1, 2]'), true);
  assert.equal(sub('[1, 2, 1, 2, 3]', '[1, 2, 3]'), true);
  assert.equal(sub('[[1], [2], [3]]', '[[2]]'), true);
  assert.equal(sub('[[1, 2]]', '[[1]]'), false);
  assert.equal(sub('[1, 2]', '[]'), true);
  assert.equal(sub('[]', '[]'), true);
  assert.equal(sub('[]', '[1]'), false);
  assert.equal(sub('[1, 2]', '[1, 2, 3]'), false);
});

test('array against set is membership, with OPA counting quirks', () => {
  assert.equal(sub('[1, 2, 3, 4, 5, 6]', '{4, 3, 2}'), true);
  assert.equal(sub('[1, 2, 3, 4, 5, 6]', '{9, 8, 7}'), false);
  assert.equal(sub('[1, 1]', '{1, 2}'), true);
  assert.equal(sub('[1]', 'set()'), true);
  assert.equal(sub('[]', 'set()'), false);
  assert.equal(sub('[[1], [2]]', '{[2]}'), true);
});

test('every other pairing is the operand error, strict or undefined', () => {
  const want = ['eval_type_error',
    'object.subset: both arguments object.subset must be of the same type or array and set'];
  for (const q of [
    'object.subset({1, 2}, [1])',
    'object.subset({"a": 1}, [1])',
    'object.subset([1], {"a": 1})',
  ]) assert.deepEqual(err(q), want);
  // Scalars reach the builtin only through a document; a literal is refused at compile time.
  for (const input of ['1', '"a"', 'null', 'true']) {
    assert.deepEqual(err('object.subset(input, input)', input), want);
    assert.deepEqual(err('object.subset({"a": 1}, input)', input), want);
  }
  assert.deepEqual(JSON.parse(rego({ query: 'x := object.subset({1, 2}, [1])', strict: false })), []);
});
