// L044-sum-product: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L044-sum-product", () => {
  assert.equal(rego({ query: "x := sum([1, 2, 3])" }), bound("x := sum([1, 2, 3])", "6"));
  assert.equal(rego({ query: "x := product([2, 3, 4])" }), bound("x := product([2, 3, 4])", "24"));
  assert.equal(rego({ query: "x := sum([])" }), bound("x := sum([])", "0"));
  assert.equal(rego({ query: "x := product([])" }), bound("x := product([])", "1"));
});
