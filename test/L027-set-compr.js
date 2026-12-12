// L027-set-compr: Set comprehensions `{t | body}` (DESIGN.md "Terms"). One element per body answer,
// equal elements standing once, nested comprehensions, no answer the empty set.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });

test('one element per answer of the body, equal elements once', () => {
  const modules = ['package test\np := {x | x := data.test.xs[_]}\nxs := [3, 1, 3]'];
  assert.equal(run(modules, 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":[1,3]}]}]');
  const nested = ['package test\np := {y | x := {z | z := data.test.xs[_]}; y := x[_]}\nxs := [2, 1]'];
  assert.equal(run(nested, 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":[1,2]}]}]');
  const empty = ['package test\np := {x | x := 1; x := 2}'];
  assert.equal(run(empty, 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":[]}]}]');
});
