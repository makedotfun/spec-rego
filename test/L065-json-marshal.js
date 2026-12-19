import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
test('json.marshal Go encoding', () => {
  assert.deepEqual(bound('x := json.marshal([{"foo": {1, 2, 3}}])'), ['[{"foo":[1,2,3]}]']);
  assert.deepEqual(bound('x := json.marshal({"b": 1, "a": [true, null, "s"]})'), ['{"a":[true,null,"s"],"b":1}']);
  assert.deepEqual(bound('x := json.marshal({1: "a", [1, 2]: "b", {3}: "c"})'), ['{"1":"a","[1,2]":"b","[3]":"c"}']);
  assert.deepEqual(bound('x := json.marshal("<a> & \\u2028")'), ['"\\u003ca\\u003e \\u0026 \\u2028"']);
  assert.deepEqual(bound('x := json.marshal([1.0, 1e3, -0.5, 123456789012345678901234567890])'),
    ['[1.0,1e3,-0.5,123456789012345678901234567890]']);
  assert.deepEqual(bound('x := json.marshal(set())'), ['[]']);
  assert.deepEqual(bound('x := json.marshal({})'), ['{}']);
  assert.deepEqual(bound('x := json.marshal("a\\nb\\u0001c")'), ['"a\\nb\\u0001c"']);
});
