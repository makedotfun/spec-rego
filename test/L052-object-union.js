// L052-object-union: object.union and object.union_n unit tests.

import assert from "node:assert/strict";
import { test } from "node:test";
import { rego } from "../src/index.js";

const run = (query, extra = {}) => rego({ query, ...extra });

test("object.union merges recursively with right bias and preserves first key spelling", () => {
  assert.equal(
    run('x := object.union({"a": {"b": 1, "c": 2}, "d": 3}, {"a": {"b": 9, "e": 4}, "d": {"f": 5}})'),
    '[{"bindings":{"x":{"a":{"b":9,"c":2,"e":4},"d":{"f":5}}},"expressions":[{"text":"x := object.union({\\"a\\": {\\"b\\": 1, \\"c\\": 2}, \\"d\\": 3}, {\\"a\\": {\\"b\\": 9, \\"e\\": 4}, \\"d\\": {\\"f\\": 5}})","value":true}]}]',
  );
  assert.equal(
    run('object.union({1: 10}, {1.0: 20})[k] == 20; x := k'),
    '[{"bindings":{"k":1,"x":1},"expressions":[{"text":"object.union({1: 10}, {1.0: 20})[k] == 20","value":true},{"text":"x := k","value":true}]}]',
  );
});

test("object.union_n merges array of objects left-to-right and handles empty array", () => {
  assert.equal(
    run("x := object.union_n([])"),
    '[{"bindings":{"x":{}},"expressions":[{"text":"x := object.union_n([])","value":true}]}]',
  );
  assert.equal(
    run('x := object.union_n([{"a": {"b": 1, "c": 2}}, {"a": {"b": 10}}, {"a": {"d": 4}}])'),
    '[{"bindings":{"x":{"a":{"b":10,"c":2,"d":4}}},"expressions":[{"text":"x := object.union_n([{\\"a\\": {\\"b\\": 1, \\"c\\": 2}}, {\\"a\\": {\\"b\\": 10}}, {\\"a\\": {\\"d\\": 4}}])","value":true}]}]',
  );
});

test("strict operand errors match OPA eval_type_error", () => {
  assert.throws(
    () => run("x := object.union(input.a, {})", { input: '{"a":1}', strict: true }),
    (err) => err.code === "eval_type_error" && err.message === "object.union: operand 1 must be object but got number",
  );
  assert.throws(
    () => run("x := object.union({}, input.b)", { input: '{"b":[]}', strict: true }),
    (err) => err.code === "eval_type_error" && err.message === "object.union: operand 2 must be object but got array",
  );
  assert.throws(
    () => run("x := object.union_n(input.arr)", { input: '{"arr":1}', strict: true }),
    (err) => err.code === "eval_type_error" && err.message === "object.union_n: operand 1 must be array but got number",
  );
  assert.throws(
    () => run("x := object.union_n(input.arr)", { input: '{"arr":[{},1]}', strict: true }),
    (err) => err.code === "eval_type_error" && err.message === "object.union_n: operand 1 must be array of objects but got array containing number",
  );
  assert.equal(run("x := object.union_n(input.arr)", { input: '{"arr":[{},1]}', strict: false }), "[]");
});
