// L027-set-compr: Set comprehensions `{t | body}`. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

test('equal values are one element, in compare order', () => {
  assert.equal(rego({ query: '{x | x = [3,1,3,2][_]}' }),
    '[{"expressions":[{"text":"{x | x = [3,1,3,2][_]}","value":[1,2,3]}]}]');
  assert.equal(rego({ query: '{x | x = 1; x == 2}' }),
    '[{"expressions":[{"text":"{x | x = 1; x == 2}","value":[]}]}]');
});

test('captured outside, declared inside', () => {
  assert.equal(rego({ query: 'x := 1; {y | y := x}' }),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},'
      + '{"text":"{y | y := x}","value":[1]}]}]');
  assert.equal(rego({ query: 'x := 1; {x | x := 2}' }),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},'
      + '{"text":"{x | x := 2}","value":[2]}]}]');
});
