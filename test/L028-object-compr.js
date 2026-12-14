import assert from 'node:assert/strict';
import { RegoError, rego } from '../src/index.js';

const out1 = JSON.parse(rego({
  modules: ['package t\np := {k: v | xs := ["a", "b"]; k = xs[i]; v = i}'],
  query: 'data.t.p',
}));
assert.deepEqual(out1[0].expressions[0].value, { a: 0, b: 1 });

const out2 = JSON.parse(rego({
  modules: ['package t\np := {k: v | k := "a"; v := 1; false}'],
  query: 'data.t.p',
}));
assert.deepEqual(out2[0].expressions[0].value, {});

assert.throws(() => rego({
  modules: ['package t\np := {k: v | xs := [1, 2]; k := "x"; v = xs[_]}'],
  query: 'data.t.p',
}), (e) => e instanceof RegoError && e.code === 'eval_conflict_error' && e.message === 'object keys must be unique');

assert.throws(() => rego({
  query: '{k: v | k := "a"}',
}), (e) => e instanceof RegoError && e.code === 'rego_unsafe_var_error');
