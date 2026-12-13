// L034-rule-conflicts: rule kinds mixed on one path, several defaults, arities that differ, and a rule
// set with rules below it (DESIGN.md "Compile stages"). Every conflict is OPA's rego_type_error
// `conflicting rules <ref> found`; each is paired with a near-identical program that compiles.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.test', extra = {}) => rego({ modules, query, ...extra });
const one = (body) => [`package test\n${body}`];
const conflict = (modules, ref, query) => assert.throws(
  () => run(modules, query),
  (err) => err.code === 'rego_type_error' && err.message === `conflicting rules ${ref} found`,
);
const value = (modules, query, expected, extra) => assert.equal(
  run(modules, query, extra),
  `[{"expressions":[{"text":${JSON.stringify(query)},"value":${expected}}]}]`,
);

test('rule kinds mixed on one path conflict, each kind alone compiles', () => {
  const kinds = {
    complete: 'p := 1',
    set: 'p contains 1',
    object: 'p[k] := 1 if k := "a"',
    function: 'p(x) := x',
  };
  const names = Object.keys(kinds);
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const ref = names[i] === 'object' || names[j] === 'object' ? 'data.test.p[k]' : 'data.test.p';
      conflict(one(`${kinds[names[i]]}\n${kinds[names[j]]}`), ref);
      conflict(one(`${kinds[names[j]]}\n${kinds[names[i]]}`), ref);
    }
  }
  value(one(kinds.complete), 'data.test.p', '1');
  value(one(kinds.set), 'data.test.p', '[1]');
  value(one(kinds.object), 'data.test.p', '{"a":1}');
  assert.equal(
    run(one(kinds.function), 'x := data.test.p(7)'),
    '[{"bindings":{"x":7},"expressions":[{"text":"x := data.test.p(7)","value":true}]}]',
  );
});

test('several definitions of one kind compile; disagreeing complete values conflict at evaluation', () => {
  value(one('p := 1 if input.x\np := 1 if input.x'), 'data.test.p', '1', { input: '{"x":true}' });
  value(one('p contains 1\np contains 2'), 'data.test.p', '[1,2]');
  value(one('p[k] := 1 if k := "a"\np[k] := 2 if k := "b"'), 'data.test.p', '{"a":1,"b":2}');
  assert.throws(
    () => run(one('p := 1\np := 2'), 'data.test.p'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'rule data.test.p produced conflicting values:\n  1 at module-0.rego:2\n  2 at module-0.rego:3',
  );
});

test('several defaults conflict, one default beside its own kind compiles', () => {
  conflict(one('default p := 1\ndefault p := 2\np := 3 if input.x'), 'data.test.p');
  conflict(one('default p := 1\ndefault p := 1'), 'data.test.p');
  conflict(
    ['package test\ndefault p := 1', 'package test\ndefault p := 2\np := 3 if input.x'],
    'data.test.p',
  );
  conflict(one('default f(x) := 0\ndefault f(x) := 1\nf(x) := x if x == 1'), 'data.test.f');
  conflict(one('default p := 1\np contains 2'), 'data.test.p');
  conflict(one('default p := 1\np[k] := 2 if k := "a"'), 'data.test.p[k]');
  conflict(one('default p := 1\np(x) := x'), 'data.test.p');
  conflict(one('default f(x) := 0\nf := 1'), 'data.test.f');
  value(one('default p := 1\np := 2 if input.x'), 'data.test.p', '2', { input: '{"x":true}' });
  value(one('default p := 1\np := 2 if input.x'), 'data.test.p', '1', { input: '{}' });
});

test('function arities that differ conflict, the default included', () => {
  conflict(one('f(x) := x\nf(x, y) := x'), 'data.test.f');
  conflict(one('f(x, y) := x\nf(x) := x'), 'data.test.f');
  conflict(one('f() := 1\nf(x) := x'), 'data.test.f');
  conflict(one('default f(x, y) := 0\nf(x) := x if x == 1'), 'data.test.f');
  conflict(one('default f(x) := 0\nf(x, y) := x if x == 1'), 'data.test.f');
  conflict(['package test\nf(x) := x', 'package test\nf(x, y) := x'], 'data.test.f');
  conflict(one('p.q(x) := x\np.q(x, y) := x'), 'data.test.p.q');
  // A call at the other arity still reports the conflict, not an arity mismatch.
  conflict(one('f(x) := x\nf(x, y) := x'), 'data.test.f', 'x := data.test.f(1, 2, 3)');
  assert.equal(
    run(one('default f(x) := 0\nf(x) := x if x == 1'), 'x := data.test.f(2)'),
    '[{"bindings":{"x":0},"expressions":[{"text":"x := data.test.f(2)","value":true}]}]',
  );
});

test('a rule set with rules below it conflicts, entries below a partial object merge', () => {
  conflict(one('p := 1\np.q := 2'), 'data.test.p');
  conflict(one('p.q := 2\np := 1'), 'data.test.p');
  conflict(one('p contains 1\np.q := 2'), 'data.test.p');
  conflict(one('p(x) := x\np.q := 2'), 'data.test.p');
  conflict(one('default p := 1\np.q := 2 if input.x'), 'data.test.p');
  conflict(one('p.q := 1\np.q.r := 2'), 'data.test.p.q');
  conflict(one('p["a"] := 1\np := 2'), 'data.test.p');
  conflict(['package test.p\nq := 1', 'package test\np := 2'], 'data.test.p');
  conflict(['package test.p\nq := 1', 'package test\np contains 2'], 'data.test.p');
  conflict(['package test.p\nq := 1', 'package test\np(x) := x'], 'data.test.p');
  value(one('p[k] := 1 if k := "a"\np.q := 2'), 'data.test.p', '{"a":1,"q":2}');
  value(one('p[k] := 1 if k := "a"\np.q contains 2'), 'data.test.p', '{"a":1,"q":[2]}');
  value(one('p["a"] := 1\np[k] := 2 if k := "b"'), 'data.test.p', '{"a":1,"b":2}');
  value(
    ['package test.p\nq := 1', 'package test\np[k] := 2 if k := "a"'],
    'data.test.p',
    '{"a":2,"q":1}',
  );
});

test('the ref named is the rule set path, however its segments are written', () => {
  conflict(one('p.q contains 1\np.q := 2'), 'data.test.p.q');
  conflict(one('p["a b"] := 1\np["a b"] contains 2'), 'data.test.p["a b"]');
  conflict(one('p[1.0] := 1\np[1.0] contains 2'), 'data.test.p[1.0]');
  conflict(one('p[true] := 1\np[true] contains 2'), 'data.test.p[true]');
  conflict(one('p contains 1\np[kk] := 2 if kk := "a"'), 'data.test.p[kk]');
});

test('a conflict is reported before the checks OPA runs after this stage', () => {
  conflict(one('f(x) := x\nf(x, y) := z'), 'data.test.f');
  conflict(one('default p := 1\ndefault p := 2\nq := z'), 'data.test.p');
  conflict(one('p := 1\np.q := 2'), 'data.test.p', 'data.test.p.q');
});
