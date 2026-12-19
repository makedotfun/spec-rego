// L046-sort: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L046-sort", () => {
  assert.equal(rego({ query: "x := sort([4, 3, 2, 1])" }), bound("x := sort([4, 3, 2, 1])", "[1,2,3,4]"));
  assert.equal(rego({ query: "x := sort({3, 1, 2})" }), bound("x := sort({3, 1, 2})", "[1,2,3]"));
});
