import assert from 'node:assert/strict';
import { RegoError, rego } from '../src/index.js';

assert.throws(() => rego({
  modules: ['package t\ndefault p := 1\ndefault p := 2'],
  query: 'data.t.p',
}), (e) => e instanceof RegoError && e.code === 'rego_type_error' && e.message.includes('multiple default rules data.t.p'));

assert.throws(() => rego({
  modules: ['package t\nf(x) := x\nf(x, y) := x'],
  query: 'data.t.f(1)',
}), (e) => e instanceof RegoError && e.code === 'rego_type_error' && e.message === 'conflicting rules data.t.f found');

assert.throws(() => rego({
  modules: ['package t\np := 1\np.q := 2'],
  query: 'data.t',
}), (e) => e instanceof RegoError && e.code === 'rego_type_error' && e.message.includes('rule data.t.p conflicts with:'));

assert.throws(() => rego({
  modules: ['package t\np := 1', 'package t.p\nq := 2'],
  query: 'data.t',
}), (e) => e instanceof RegoError && e.code === 'rego_type_error' && e.message.includes('package t.p conflicts with rule p'));

const ok = JSON.parse(rego({
  modules: ['package t\np[k] := 1 if { k := "a" }\np.q := 2'],
  query: 'data.t.p',
}));
assert.deepEqual(ok[0].expressions[0].value, { a: 1, q: 2 });
