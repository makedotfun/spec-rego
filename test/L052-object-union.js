import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function values(query, input) {
  return JSON.parse(rego({ query, input })).map(row => row.expressions[0].value);
}

test('only objects merge, including nested objects under structural keys', () => {
  const expr = 'object.union({[1]: {"a": {1, 2}, "b": [0], "c": false}}, ' +
    '{[1]: {"a": {3}, "b": [], "d": null}})[[1]]';
  assert.deepEqual(values(expr), [{ a: [3], b: [], c: false, d: null }]);
});

test('union_n resets only the branch replaced by a non-object', () => {
  const input = '[{"p":{"a":{"old":1},"b":true}},{"p":{"a":null}},' +
    '{},{"p":{"a":{"x":2}}},{"p":{"a":{"y":3}}}]';
  assert.deepEqual(values('object.union_n(input)', input), [{ p: { a: { x: 2, y: 3 }, b: true } }]);
  assert.deepEqual(values('object.union_n([])'), [{}]);
});

test('equal keys retain the spelling chosen by each builtin', () => {
  assert.deepEqual(values('object.union({1.0: 0}, {1: 2})'), [{ '1.0': 2 }]);
  assert.deepEqual(values('object.union_n([{1.0: 0}, {1: 2}])'), [{ '1': 2 }]);
});

test('bad operands are undefined by default and report the first type error in strict mode', () => {
  const cases = [
    ['object.union(input, {})', 'false', 'object.union: operand 1 must be object but got boolean'],
    ['object.union({}, input)', '[]', 'object.union: operand 2 must be object but got array'],
    ['object.union_n(input)', '{}', 'object.union_n: operand 1 must be array but got object'],
    ['object.union_n(input)', '[{},null,0]', 'object.union_n: operand 1 must be array of objects but got array containing null'],
  ];
  for (const [query, input, message] of cases) {
    assert.deepEqual(values(query, input), []);
    assert.throws(() => rego({ query, input, strict: true }), { code: 'eval_type_error', message });
  }
});
