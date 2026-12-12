// L028-object-compr: Object comprehensions `{k: v | body}` (DESIGN.md "Terms"). One entry per body
// answer, variables captured from outside read as bound there, a key repeated with another value the conflict.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });

test('one entry per answer of the body', () => {
  const modules = ['package test\np := {k: v * 2 | v := data.test.xs[k]}\nxs := [10, 20]'];
  assert.equal(
    run(modules, 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":{"0":20,"1":40}}]}]',
  );
  const closure = ['package test\np contains x if { y = 1; x = {"foo": y | y = 1} }'];
  assert.equal(
    run(closure, 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":[{"foo":1}]}]}]',
  );
  const empty = ['package test\np := {k: 1 | false}'];
  assert.equal(run(empty, 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":{}}]}]');
});

test('a key repeated with another value conflicts, with the same value stands once', () => {
  const clash = ['package test\np := {"a": v | v := [1, 2][_]}'];
  assert.throws(
    () => run(clash, 'data.test.p'),
    (err) => err.code === 'eval_conflict_error' && err.message === 'object keys must be unique',
  );
  const same = ['package test\np := {"a": 1 | v := [1, 2][_]}'];
  assert.equal(run(same, 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":{"a":1}}]}]');
});
