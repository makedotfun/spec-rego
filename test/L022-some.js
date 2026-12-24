// L022-some: `some x, y` declared locals (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, input) => JSON.parse(rego({ modules, query, input }));
const bound = (modules, query, input) => run(modules, query, input).map((row) => row.bindings?.x);
const code = (fn) => {
  try {
    fn();
  } catch (err) {
    return err.code;
  }
  return null;
};

test('a declared local is bound by the rest of the body', () => {
  const mod = 'package test\n\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n';
  assert.deepEqual(bound([mod], 'data.test.p = x', '{"foos":[2,1,0]}'), [1]);
  assert.deepEqual(bound([mod], 'data.test.p = x', '{"foos":["foo"]}'), []);
});

test('several names in one declaration', () => {
  const mod = 'package test\n\np contains [a, b] if {\n\tsome a, b\n\ta = input.xs[_]\n\tb = input.xs[_]\n\ta < b\n}\n';
  assert.deepEqual(bound([mod], 'data.test.p = x', '{"xs":[3,1,2]}'), [[[1, 2], [1, 3], [2, 3]]]);
});

test('a declaration shadows an outer variable of the same name', () => {
  const mod = 'package test\n\np := [x, q] if {\n\tx := 1\n\tq := [y | some x; x = 2; y := x]\n}\n';
  assert.deepEqual(bound([mod], 'data.test.p = x'), [[1, [2]]]);
});

test('some in, with patterns, still reads as membership', () => {
  assert.deepEqual(bound([], 'some x in [1, 2]; x == 2'), [2]);
  const rows = run([], 'some [a, b] in [[1, 2], [3, 4]]; x := a + b');
  assert.deepEqual(rows.map((row) => row.bindings?.x), [3, 7]);
  const obj = run([], 'some {"k": v} in [{"k": 5}]; x := v');
  assert.deepEqual(obj.map((row) => row.bindings?.x), [5]);
  const keyed = run([], 'some k, v in {"a": 1}; x := [k, v]');
  assert.deepEqual(keyed.map((row) => row.bindings?.x), [['a', 1]]);
});

test('a declaration of a non-variable is a parse error', () => {
  assert.equal(code(() => run([], 'some 1')), 'rego_parse_error');
  assert.equal(code(() => run([], 'some [a, b]')), 'rego_parse_error');
  assert.equal(code(() => run([], 'some x, 1')), 'rego_parse_error');
});

test('an unused declared variable is a compile error', () => {
  const mod = 'package test\n\np if {\n\tsome x\n\ttrue\n}\n';
  assert.equal(code(() => run([mod], 'data.test.p = x')), 'rego_compile_error');
});
