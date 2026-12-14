import assert from 'node:assert/strict';
import { RegoError, rego } from '../src/index.js';

const out1 = JSON.parse(rego({
  modules: ['package a.b\np := 1', 'package a.c\nq := 2'],
  query: 'data.a[k] = v',
}));
assert.deepEqual(out1.map((r) => r.bindings), [
  { k: 'b', v: { p: 1 } },
  { k: 'c', v: { q: 2 } },
]);

const out2 = JSON.parse(rego({
  modules: ['package a.b\np := 1', 'package a.c\nq := 2'],
  query: 'data[x][y].p',
}));
assert.deepEqual(out2.map((r) => r.bindings), [{ x: 'a', y: 'b' }]);

const out3 = JSON.parse(rego({
  modules: ['package a\nf(x) := x + 1', 'package b\np := 1 if { false }'],
  query: 'data[k] = v',
}));
assert.deepEqual(out3.map((r) => r.bindings), [
  { k: 'a', v: {} },
  { k: 'b', v: {} },
]);

assert.throws(() => rego({
  modules: ['package a.b\np := 1\np := 2', 'package a.c\nq := 3'],
  query: 'data.a[k] = v',
}), (e) => e instanceof RegoError && e.code === 'eval_conflict_error');

const out4 = JSON.parse(rego({
  modules: ['package a.b\np := 1\np := 2', 'package a.c\nq := 3'],
  query: 'data.a[k].q',
}));
assert.deepEqual(out4.map((r) => r.bindings), [{ k: 'c' }]);
