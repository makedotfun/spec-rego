// L048-array-reverse-flatten: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L048-array-reverse-flatten", () => {
  assert.equal(rego({ query: "x := array.reverse([1, 2, 3])" }), bound("x := array.reverse([1, 2, 3])", "[3,2,1]"));
  assert.equal(rego({ query: "x := array.flatten([[1, [2]], 3])" }), bound("x := array.flatten([[1, [2]], 3])", "[1,[2],3]"));
});
