import assert from 'node:assert/strict';
import { RegoError, rego } from '../src/index.js';

const r1 = JSON.parse(rego({
  query: 'json.filter({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a/b/c", "e"})',
}));
assert.deepEqual(r1[0].expressions[0].value, { a: { b: { c: 7 } }, e: 9 });

const r2 = JSON.parse(rego({
  query: 'json.filter({"a/b": {"c~d": 1, "x": 2}}, ["a~1b/c~0d"])',
}));
assert.deepEqual(r2[0].expressions[0].value, { 'a/b': { 'c~d': 1 } });

assert.throws(() => rego({
  input: '{"x": [123]}',
  query: 'json.filter({"a": 1}, input.x)',
  strict: true,
}), (e) => e instanceof RegoError && e.code === 'eval_type_error');
