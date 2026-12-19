// L053-object-subset: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L053-object-subset", () => {
  assert.equal(rego({ query: "x := object.subset({\"a\": 1, \"b\": 2}, {\"a\": 1})" }), bound("x := object.subset({\"a\": 1, \"b\": 2}, {\"a\": 1})", "true"));
  assert.equal(rego({ query: "x := object.subset([1, 2], {1})" }), bound("x := object.subset([1, 2], {1})", "true"));
});
