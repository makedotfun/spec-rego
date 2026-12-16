import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

test('object.union', () => {
  assert.equal(run('object.union({"a": 1}, {"b": 2})'), '[{"expressions":[{"text":"object.union({\\"a\\": 1}, {\\"b\\": 2})","value":{"a":1,"b":2}}]}]');
  assert.equal(run('object.union({"a": 1}, {"a": 2})'), '[{"expressions":[{"text":"object.union({\\"a\\": 1}, {\\"a\\": 2})","value":{"a":2}}]}]');
});

test('object.union_n', () => {
  assert.equal(run('object.union_n([{"a": {"b": 1}}, {"a": {"c": 2}}])'), '[{"expressions":[{"text":"object.union_n([{\\"a\\": {\\"b\\": 1}}, {\\"a\\": {\\"c\\": 2}}])","value":{"a":{"b":1,"c":2}}}]}]');
  assert.equal(run('object.union_n([])'), '[{"expressions":[{"text":"object.union_n([])","value":{}}]}]');
});

test('object.union type error', () => {
  assert.throws(() => run('object.union(1, {})'), (err) => err.code === 'rego_type_error' || err.code === 'eval_type_error');
});
