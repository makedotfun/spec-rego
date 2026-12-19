// L043-count: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L043-count", () => {
  assert.equal(rego({ query: "x := count([1, 2, 3])" }), bound("x := count([1, 2, 3])", "3"));
  assert.equal(rego({ query: "x := count(\"hello\")" }), bound("x := count(\"hello\")", "5"));
  assert.equal(rego({ query: "x := count({1, 2})" }), bound("x := count({1, 2})", "2"));
});
