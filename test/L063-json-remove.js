import assert from 'node:assert/strict';
import { RegoError, rego } from '../src/index.js';

const r1 = JSON.parse(rego({
  query: 'json.remove({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a/b/c", "e"})',
}));
assert.deepEqual(r1[0].expressions[0].value, { a: { b: { d: 8 } } });

const r2 = JSON.parse(rego({
  query: 'json.remove({"a": [10, 20, 30]}, ["a/0", "a/2"])',
}));
assert.deepEqual(r2[0].expressions[0].value, { a: [20] });

assert.throws(() => rego({
  input: '{"x": "bad"}',
  query: 'json.remove({"a": 1}, input.x)',
  strict: true,
}), (e) => e instanceof RegoError && e.code === 'eval_type_error');
