// L055-concat-split: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L055-concat-split", () => {
  assert.equal(rego({ query: "x := concat(\",\", [\"a\", \"b\"])" }), bound("x := concat(\",\", [\"a\", \"b\"])", "\"a,b\""));
  assert.equal(rego({ query: "x := split(\"a.b\", \".\")" }), bound("x := split(\"a.b\", \".\")", "[\"a\",\"b\"]"));
  assert.equal(rego({ query: "x := strings.split_n(\"a.b.c\", \".\", 2)" }), bound("x := strings.split_n(\"a.b.c\", \".\", 2)", "[\"a\",\"b\"]"));
});
