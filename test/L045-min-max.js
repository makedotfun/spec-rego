// L045-min-max: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L045-min-max", () => {
  assert.equal(rego({ query: "x := max([1, 3, 2])" }), bound("x := max([1, 3, 2])", "3"));
  assert.equal(rego({ query: "x := min({3, 1, 2})" }), bound("x := min({3, 1, 2})", "1"));
});
