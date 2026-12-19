// L043-count: count over arrays, objects, sets and strings (code points).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('count of each composite kind', () => {
  assert.equal(run('x := count([1, 2, 3])'), bound('x := count([1, 2, 3])', '3'));
  assert.equal(run('x := count({"a": 1, "b": 2})'), bound('x := count({"a": 1, "b": 2})', '2'));
  assert.equal(run('x := count({1, 2, 2})'), bound('x := count({1, 2, 2})', '2'));
  assert.equal(run('x := count(set())'), bound('x := count(set())', '0'));
});

test('count of a string is its code points', () => {
  assert.equal(run('x := count("hello")'), bound('x := count("hello")', '5'));
  assert.equal(run('x := count("")'), bound('x := count("")', '0'));
  assert.equal(run('x := count("a\\u{1f600}b")'), bound('x := count("a\\u{1f600}b")', '3'));
});

test('count of a scalar is the operand type error', () => {
  assert.throws(
    () => run('x := count(null)', { strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'count: operand 1 must be one of {array, object, set, string} but got null',
  );
  assert.equal(run('x := count(1)'), '[]');
});
