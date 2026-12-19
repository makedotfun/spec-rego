// L052-object-union: expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test("L052-object-union", () => {
  assert.equal(rego({ query: "x := object.union({\"a\": {\"x\": 1}}, {\"a\": {\"y\": 2}})" }), bound("x := object.union({\"a\": {\"x\": 1}}, {\"a\": {\"y\": 2}})", "{\"a\":{\"x\":1,\"y\":2}}"));
  assert.equal(rego({ query: "x := object.union_n([{\"a\": 1}, {\"b\": 2}])" }), bound("x := object.union_n([{\"a\": 1}, {\"b\": 2}])", "{\"a\":1,\"b\":2}"));
});
