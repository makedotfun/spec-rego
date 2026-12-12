// L021-not: Negation: `not expr`, undefined as true. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":[1,2,3],"b":{"v1":"hello","v2":"goodbye"},"f":false,"t":true}';
const run = (query, extra = {}) => rego({ query, input, ...extra });
const values = (query, extra = {}) => JSON.parse(run(query, extra)).map((row) => row.expressions.at(-1).value);

test('a negated constant holds exactly when it is false', () => {
  assert.deepEqual(values('not false'), [true]);
  assert.deepEqual(values('not true'), []);
  assert.deepEqual(values('not null'), []);
  assert.deepEqual(values('not 0'), []);
  assert.deepEqual(values('not ""'), []);
});

test('undefined inside a negation is true', () => {
  assert.deepEqual(values('not input.zzz'), [true]);
  assert.deepEqual(values('not input.b.zzz'), [true]);
  assert.deepEqual(values('not input.a[9]'), [true]);
  assert.deepEqual(values('not input.f'), [true]);
  assert.deepEqual(values('not input.t'), []);
  assert.deepEqual(values('not input.a'), []);
});

test('a negated equality, call and comparison', () => {
  assert.deepEqual(values('not true = false'), [true]);
  assert.deepEqual(values('not true = true'), []);
  assert.deepEqual(values('not input.a[0] = 2'), [true]);
  assert.deepEqual(values('not input.a[0] = 1'), []);
  assert.deepEqual(values('not input.a[0] < 0'), [true]);
  assert.deepEqual(values('not input.a[0] > 0'), []);
});

test('the variables bound around a negation are seen inside it', () => {
  assert.deepEqual(values('k := "v0"; not input.b[k]'), [true]);
  assert.deepEqual(values('k := "v1"; not input.b[k]'), []);
  const modules = ['package test\np := y if {\n\ty := "v0"\n\tnot data.test.q[y]\n}\nq contains x if {\n\tdata.b[x] = v\n}\n'];
  assert.deepEqual(values('data.test.p', { modules, data: '{"b":{"v1":"hello","v2":"goodbye"}}' }), ['v0']);
});

test('nothing bound inside a negation escapes it', () => {
  // The inner ref can bind i, so the negation does not hold, and i stays unbound outside either way.
  assert.deepEqual(values('not input.a[i]'), []);
  assert.deepEqual(values('not input.zzz[i]; i := 7'), [true]);
});

test('a negated rule reference', () => {
  const modules = ['package generated\np if {\n\tnot data.generated.q\n}\nq if {\n\tfalse\n}\nq := false\n'];
  assert.deepEqual(values('data.generated.p', { modules, data: '{}' }), [true]);
  const defined = ['package generated\np if {\n\tnot data.generated.q\n}\nq := 1\n'];
  assert.deepEqual(values('data.generated.p', { modules: defined, data: '{}' }), []);
});

test('a negated assignment cannot be compiled', () => {
  assert.throws(
    () => run('x := 1; not y := x'),
    (err) => err.code === 'rego_compile_error' && err.message === 'cannot assign vars inside negated expression',
  );
});
