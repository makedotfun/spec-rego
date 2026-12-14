// L028-object-compr: Object comprehensions `{k: v | body}`. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

test('an entry for every env the body holds under', () => {
  assert.equal(rego({ query: '{k: v | [k, v] = [["a",1],["b",2]][_]}' }),
    '[{"expressions":[{"text":"{k: v | [k, v] = [[\\"a\\",1],[\\"b\\",2]][_]}","value":{"a":1,"b":2}}]}]');
  assert.equal(rego({ query: '{k: v | k = "a"; v = 1; false}' }),
    '[{"expressions":[{"text":"{k: v | k = \\"a\\"; v = 1; false}","value":{}}]}]');
  assert.equal(rego({ query: 'x := 1; {"a": x | x := 2}' }),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},'
      + '{"text":"{\\"a\\": x | x := 2}","value":{"a":2}}]}]');
});

test('equal keys: one entry, or the conflict', () => {
  assert.equal(rego({ query: '{k: v | [k, v] = [["a",1],["a",1]][_]}' }),
    '[{"expressions":[{"text":"{k: v | [k, v] = [[\\"a\\",1],[\\"a\\",1]][_]}","value":{"a":1}}]}]');
  assert.throws(() => rego({ query: '{k: v | [k, v] = [["a",1],["a",2]][_]}' }), (err) => {
    assert.deepEqual([err.code, err.message], ['eval_conflict_error', 'object keys must be unique']);
    return true;
  });
});
