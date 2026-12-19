import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
test('json.marshal_with_options', () => {
  assert.deepEqual(bound('x := json.marshal_with_options([1, 2], {"indent": "  "})'), ['[\n  1,\n  2\n]']);
  assert.deepEqual(bound('x := json.marshal_with_options([1, 2], {})'), ['[1,2]']);
  assert.deepEqual(bound('x := json.marshal_with_options([1], {"pretty": true})'), ['[\n\t1\n]']);
  assert.deepEqual(bound('x := json.marshal_with_options([1], {"pretty": false, "prefix": "NO!", "indent": "BAD"})'), ['[1]']);
  assert.deepEqual(bound('x := json.marshal_with_options({"foo": "bar", "bar": "baz"}, {"prefix": "JSON => "})'),
    ['JSON => {\nJSON => \t"bar": "baz",\nJSON => \t"foo": "bar"\nJSON => }']);
  assert.deepEqual(bound('x := json.marshal_with_options([], {"indent": "    ", "prefix": "---"})'), ['---[]']);
  assert.deepEqual(bound('x := json.marshal_with_options({"a": {}}, {"indent": " "})'), ['{\n "a": {}\n}']);
  assert.throws(() => rego({ query: 'x := json.marshal_with_options([], {"nope": true})', strict: true }),
    { code: 'eval_type_error', message: 'json.marshal_with_options: operand 2 object contained unknown key "nope"' });
});
