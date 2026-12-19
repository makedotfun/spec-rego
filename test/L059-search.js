// L059-search: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L059-search", () => {
  assert.equal(rego({ query: "x := contains(\"abc\", \"b\")" }), bound("x := contains(\"abc\", \"b\")", "true"));
  assert.equal(rego({ query: "x := indexof(\"abcabc\", \"bc\")" }), bound("x := indexof(\"abcabc\", \"bc\")", "1"));
  assert.equal(rego({ query: "x := indexof_n(\"aaa\", \"aa\")" }), bound("x := indexof_n(\"aaa\", \"aa\")", "[0,1]"));
  assert.equal(rego({ query: "x := strings.count(\"aaa\", \"aa\")" }), bound("x := strings.count(\"aaa\", \"aa\")", "1"));
});
