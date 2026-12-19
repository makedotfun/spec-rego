// L043-count: count over arrays, objects, sets and strings (code points), as OPA v1.23.0 counts.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, opts = {}) => {
  const rows = JSON.parse(rego({ modules: [], query, ...opts }));
  return rows.map((r) => r.expressions[0].value);
};

test('count: arrays, objects, sets', () => {
  assert.deepEqual(value('count([1, 2, 3])'), [3]);
  assert.deepEqual(value('count([])'), [0]);
  assert.deepEqual(value('count({"a": 1, "b": 2})'), [2]);
  assert.deepEqual(value('count({})'), [0]);
  assert.deepEqual(value('count({1, 2, 2, 3})'), [3]);
  assert.deepEqual(value('count(set())'), [0]);
});

test('count: strings count code points, not UTF-16 units', () => {
  assert.deepEqual(value('count("hello")'), [5]);
  assert.deepEqual(value('count("")'), [0]);
  assert.deepEqual(value('count("a\\u{1F600}b")'), [3]);
  assert.deepEqual(value('count("e\\\\u0301")'), [2]);
});

test('count: wrong operand type is eval_type_error in OPA words (strict)', () => {
  const bad = (x) => () => rego({
    modules: [], query: 'count(input.x)', input: JSON.stringify({ x }), strict: true,
  });
  assert.throws(bad(1), (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, 'eval_type_error');
    assert.equal(
      err.message,
      'count: operand 1 must be one of {array, object, set, string} but got number',
    );
    return true;
  });
  assert.throws(bad(true), (err) => err.code === 'eval_type_error' && err.message.endsWith('but got boolean'));
  assert.throws(bad(null), (err) => err.code === 'eval_type_error' && err.message.endsWith('but got null'));
});

test('count: non-strict wrong type leaves the call undefined', () => {
  const rows = rego({ modules: [], query: 'x := count(input.y)', input: '{"y": 1}' });
  assert.deepEqual(JSON.parse(rows), []);
});
