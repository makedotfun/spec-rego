// L049-sets: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L049-sets", () => {
  assert.equal(rego({ query: "x := {1, 2} & {2, 3}" }), bound("x := {1, 2} & {2, 3}", "[2]"));
  assert.equal(rego({ query: "x := {1} | {2}" }), bound("x := {1} | {2}", "[1,2]"));
  assert.equal(rego({ query: "x := intersection({{1, 2}, {2, 3}})" }), bound("x := intersection({{1, 2}, {2, 3}})", "[2]"));
  assert.equal(rego({ query: "x := union({{1}, {2}})" }), bound("x := union({{1}, {2}})", "[1,2]"));
});
