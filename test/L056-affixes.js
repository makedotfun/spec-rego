// L056-affixes: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L056-affixes", () => {
  assert.equal(rego({ query: "x := startswith(\"abc\", \"ab\")" }), bound("x := startswith(\"abc\", \"ab\")", "true"));
  assert.equal(rego({ query: "x := endswith(\"abc\", \"bc\")" }), bound("x := endswith(\"abc\", \"bc\")", "true"));
  assert.equal(rego({ query: "x := strings.any_prefix_match([\"abc\"], [\"a\"])" }), bound("x := strings.any_prefix_match([\"abc\"], [\"a\"])", "true"));
});
