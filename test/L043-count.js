// L043-count: count over arrays, objects, sets and strings (code points), and its operand error.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query) => JSON.parse(rego({ query }))[0].expressions[0].value;

test('elements, keys and members', () => {
  assert.equal(value('count([1, 2, 3])'), 3);
  assert.equal(value('count([])'), 0);
  assert.equal(value('count({"a": 1, "b": 2})'), 2);
  assert.equal(value('count({1, 2, 2})'), 2);
  assert.equal(value('count(set())'), 0);
});

test('a string counts code points, not UTF-16 units', () => {
  assert.equal(value('count("hello")'), 5);
  assert.equal(value('count("")'), 0);
  assert.equal(value('count("\u{1F600}\u{1F601}")'), 2);
  assert.equal(value('count("e\u0301")'), 2);
});

test('a wrong operand is OPA\u2019s type error', () => {
  assert.deepEqual(JSON.parse(rego({ query: 'x := count(input)', input: '1' })), []);
  assert.throws(
    () => rego({ query: 'x := count(input)', input: '1', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message
      === 'count: operand 1 must be one of {array, object, set, string} but got number',
  );
  assert.throws(
    () => rego({ query: 'x := count(input)', input: 'null', strict: true }),
    (err) => err.message.endsWith('but got null'),
  );
});
