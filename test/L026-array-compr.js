// L026-array-compr: Array comprehensions `[t | body]`. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

test('the head term for every env the body holds under, in order, duplicates kept', () => {
  assert.equal(run('[x | x = [2,3][_]]'),
    '[{"expressions":[{"text":"[x | x = [2,3][_]]","value":[2,3]}]}]');
  assert.equal(run('[1 | x = [1,2][_]]'),
    '[{"expressions":[{"text":"[1 | x = [1,2][_]]","value":[1,1]}]}]');
  assert.equal(run('[x | x = 1; x == 2]'),
    '[{"expressions":[{"text":"[x | x = 1; x == 2]","value":[]}]}]');
  assert.equal(run('[input.zzz | true]', { input: '{}' }),
    '[{"expressions":[{"text":"[input.zzz | true]","value":[]}]}]');
});

test('a variable bound outside is captured, one declared inside is its own', () => {
  assert.equal(run('x := 1; [y | y := x]'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},'
      + '{"text":"[y | y := x]","value":[1]}]}]');
  assert.equal(run('x := 1; [x | x := 2]'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},'
      + '{"text":"[x | x := 2]","value":[2]}]}]');
});
