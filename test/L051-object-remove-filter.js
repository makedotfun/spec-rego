// L051-object-remove-filter: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L051-object-remove-filter", () => {
  assert.equal(rego({ query: "x := object.remove({\"a\": 1, \"b\": 2}, {\"a\"})" }), bound("x := object.remove({\"a\": 1, \"b\": 2}, {\"a\"})", "{\"b\":2}"));
  assert.equal(rego({ query: "x := object.filter({\"a\": 1, \"b\": 2}, {\"a\"})" }), bound("x := object.filter({\"a\": 1, \"b\": 2}, {\"a\"})", "{\"a\":1}"));
});
