// L047-array-concat-slice: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L047-array-concat-slice", () => {
  assert.equal(rego({ query: "x := array.concat([1], [2, 3])" }), bound("x := array.concat([1], [2, 3])", "[1,2,3]"));
  assert.equal(rego({ query: "x := array.slice([1, 2, 3], 1, 3)" }), bound("x := array.slice([1, 2, 3], 1, 3)", "[2,3]"));
});
