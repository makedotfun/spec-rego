// L050-object-get-keys: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L050-object-get-keys", () => {
  assert.equal(rego({ query: "x := object.get({\"a\": 1}, \"b\", 9)" }), bound("x := object.get({\"a\": 1}, \"b\", 9)", "9"));
  assert.equal(rego({ query: "x := object.keys({\"a\": 1})" }), bound("x := object.keys({\"a\": 1})", "[\"a\"]"));
});
