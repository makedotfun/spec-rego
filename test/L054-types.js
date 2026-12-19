// L054-types: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L054-types", () => {
  assert.equal(rego({ query: "x := is_array([])" }), bound("x := is_array([])", "true"));
  assert.equal(rego({ query: "x := is_set([])" }), bound("x := is_set([])", "false"));
  assert.equal(rego({ query: "x := type_name({1})" }), bound("x := type_name({1})", "\"set\""));
});
