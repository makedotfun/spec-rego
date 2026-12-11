// L008-default: `default` rules (DESIGN.md "Leaves", "Where OPA v1.23.0 decides"). Expected outcomes are OPA v1.23.0's:
// a default answers only when every definition is undefined; a function default and the error for several defaults
// are other leaves' (L011-functions, L034-rule-conflicts) and are not tested here.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, modules) => rego({ query, modules });

test('a lone default answers, in each of its three spellings', () => {
  assert.equal(run('data.test.p', ['package test\ndefault p := 1']), '[{"expressions":[{"text":"data.test.p","value":1}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p = 1']), '[{"expressions":[{"text":"data.test.p","value":1}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p']), '[{"expressions":[{"text":"data.test.p","value":true}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p := false']), '[{"expressions":[{"text":"data.test.p","value":false}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p := null']), '[{"expressions":[{"text":"data.test.p","value":null}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p := "s"']), '[{"expressions":[{"text":"data.test.p","value":"s"}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p := 1.50']), '[{"expressions":[{"text":"data.test.p","value":1.50}]}]');
});

test('a default value may be a collection', () => {
  assert.equal(run('data.test.p', ['package test\ndefault p := [1, 2]']), '[{"expressions":[{"text":"data.test.p","value":[1,2]}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p := {"k": 1}']), '[{"expressions":[{"text":"data.test.p","value":{"k":1}}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p := {1, 2}']), '[{"expressions":[{"text":"data.test.p","value":[1,2]}]}]');
});

test('a default beside definitions answers only when they do not', () => {
  const undef = 'package test\np := 2 if { false }\ndefault p := 1';
  assert.equal(run('data.test.p', [undef]), '[{"expressions":[{"text":"data.test.p","value":1}]}]');
  const bare = 'package test\np := 2 if { false }\ndefault p';
  assert.equal(run('data.test.p', [bare]), '[{"expressions":[{"text":"data.test.p","value":true}]}]');
  const eq = 'package test\np := 2 if { false }\ndefault p = 1';
  assert.equal(run('data.test.p', [eq]), '[{"expressions":[{"text":"data.test.p","value":1}]}]');
  const answering = 'package test\np := 2 if { true }\ndefault p := 1';
  assert.equal(run('data.test.p', [answering]), '[{"expressions":[{"text":"data.test.p","value":2}]}]');
  const bareAnswering = 'package test\np := 2 if { true }\ndefault p';
  assert.equal(run('data.test.p', [bareAnswering]), '[{"expressions":[{"text":"data.test.p","value":2}]}]');
});

test('a conflicting definition stops the query, the default does not hide it', () => {
  assert.throws(
    () => run('data.test.p', ['package test\np := 2 if { 1 == 1 }\np := 3 if { 1 == 1 }\ndefault p := 1']),
    (err) =>
      err.code === 'eval_conflict_error' &&
      err.message === 'rule data.test.p produced conflicting values:\n  2 at module-0.rego:2\n  3 at module-0.rego:3',
  );
});

test('a default under a ground multi-segment head answers its path', () => {
  assert.equal(run('data.test.p', ['package test\ndefault p.q := 1']), '[{"expressions":[{"text":"data.test.p","value":{"q":1}}]}]');
  assert.equal(run('data.test.p.q', ['package test\ndefault p.q := 1']), '[{"expressions":[{"text":"data.test.p.q","value":1}]}]');
  assert.equal(run('data.test', ['package test\ndefault p.q := 1']), '[{"expressions":[{"text":"data.test","value":{"p":{"q":1}}}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p["k"] := 1']), '[{"expressions":[{"text":"data.test.p","value":{"k":1}}]}]');
});

test('a rule reading a lone default sees the default value', () => {
  const modules = ['package test\ndefault p := 1\nq := x if { x := data.test.p }'];
  assert.equal(run('data.test.q', modules), '[{"expressions":[{"text":"data.test.q","value":1}]}]');
  assert.equal(run('x := data.test.p', modules), '[{"bindings":{"x":1},"expressions":[{"text":"x := data.test.p","value":true}]}]');
});

test('a default merges across modules, in file order', () => {
  const modules = ['package test\np := 2 if { false }', 'package test\ndefault p := 9'];
  assert.equal(run('data.test.p', modules), '[{"expressions":[{"text":"data.test.p","value":9}]}]');
  assert.equal(run('data.test.p', ['package test\ndefault p := 9', 'package test\nq := 1']), '[{"expressions":[{"text":"data.test.p","value":9}]}]');
});

test('a default that cannot be valued answers nothing', () => {
  assert.equal(run('data.test.p', ['package test\ndefault p := {[1]}']), '[]');
});
