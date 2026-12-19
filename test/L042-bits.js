// L042-bits: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L042-bits", () => {
  assert.equal(rego({ query: "x := bits.and(7, 3)" }), bound("x := bits.and(7, 3)", "3"));
  assert.equal(rego({ query: "x := bits.negate(5)" }), bound("x := bits.negate(5)", "-6"));
  assert.equal(rego({ query: "x := bits.lsh(1, 10)" }), bound("x := bits.lsh(1, 10)", "1024"));
  assert.equal(rego({ query: "x := bits.rsh(-8, 2)" }), bound("x := bits.rsh(-8, 2)", "-2"));
});
