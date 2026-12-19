// L039-rounding: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L039-rounding", () => {
  assert.equal(rego({ query: "x := abs(-1.5)" }), bound("x := abs(-1.5)", "1.5"));
  assert.equal(rego({ query: "x := ceil(1.01)" }), bound("x := ceil(1.01)", "2"));
  assert.equal(rego({ query: "x := floor(-1.001)" }), bound("x := floor(-1.001)", "-2"));
  assert.equal(rego({ query: "x := round(2.5)" }), bound("x := round(2.5)", "3"));
  assert.equal(rego({ query: "x := round(-2.5)" }), bound("x := round(-2.5)", "-3"));
});
