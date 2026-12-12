// L034-rule-conflicts: rule conflicts at compile time (DESIGN.md "Compile stages"). Mixed kinds, several
// defaults, arities that differ, a ground rule with rules below it, a function below a dynamic rule, and a
// package declared where a ground rule stands, each in OPA v1.23.0's words; the near twins beside them compile.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.test') => rego({ modules, query });
const fails = (modules, message) => assert.throws(
  () => run(modules),
  (err) => err.code === 'rego_type_error' && err.message === message,
);

test('several defaults, and arities that differ', () => {
  fails(
    ['package test\ndefault p := 1\ndefault p := 2\np := 3 if { input.x }'],
    'multiple default rules data.test.p found at module-0.rego:2, module-0.rego:3',
  );
  fails(
    ['package test\ndefault p.q.r = 3\np.q.r if { true }', 'package test.p.q\ndefault r = 4\nr = 2'],
    'multiple default rules data.test.p.q.r found at module-0.rego:2, module-1.rego:2',
  );
  fails(['package test\nf(x) := x\nf(x, y) := x'], 'conflicting rules data.test.f found');
  fails(['package test\ndefault f(_) = 100\nf(x, y) = x if { x == y }'], 'conflicting rules data.test.f found');
  assert.equal(run(['package test\ndefault p := 1\np := 2 if { input.x }']), '[{"expressions":[{"text":"data.test","value":{"p":1}}]}]');
});

test('kinds mixed on one path', () => {
  fails(['package test\np := 1\np contains 2'], 'conflicting rules data.test.p found');
  fails(['package test\np contains 1\np[k] contains 2 if { k := "a" }'], 'conflicting rules data.test.p[k] found');
  fails(['package test\np[k] contains 2 if { k := "a" }\np contains 1'], 'conflicting rules data.test.p found');
  fails(['package test\np.q := 1\np.q[r] := 2 if { r := "foo" }'], 'conflicting rules data.test.p.q[r] found');
  fails(['package test\nf(x) := x\nf := 1'], 'conflicting rules data.test.f found');
  assert.equal(
    run(['package test\np[k] := 1 if { k := "a" }\np.q := 2']),
    '[{"expressions":[{"text":"data.test","value":{"p":{"a":1,"q":2}}}]}]',
  );
});

test('a ground rule with rules below it, a function below a dynamic rule', () => {
  fails(
    ['package test\np := 1\np.q := 2\np.r := 3'],
    'rule data.test.p conflicts with:\n  rule data.test.p.q at module-0.rego:3\n  rule data.test.p.r at module-0.rego:4',
  );
  fails(
    ['package test\np contains v if { v := 1 }\np.q := 42'],
    'rule data.test.p conflicts with:\n  rule data.test.p.q at module-0.rego:3',
  );
  fails(
    ['package test\np[k] := 1 if { k := "a" }\np.q.f(x) := x'],
    'rule data.test.p[k] conflicts with:\n  rule data.test.p.q.f at module-0.rego:3',
  );
  assert.equal(
    run(['package test\np[k] := 1 if { k := "a" }\np.q := 2'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":{"a":1,"q":2}}]}]',
  );
});

test('a package declared where a ground rule stands', () => {
  fails(
    ['package test\np.q.r if { true }', 'package test.p.q.r'],
    'package test.p.q.r conflicts with rule p.q.r defined at module-0.rego:2',
  );
  assert.equal(
    run(['package test\np[x] := y if { x := "a"; y := "b" }', 'package test.p\nq := 1']),
    '[{"expressions":[{"text":"data.test","value":{"p":{"a":"b","q":1}}}]}]',
  );
});
