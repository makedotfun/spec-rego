// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's, from its jsonbuiltins marshal_with_options cases and Go's MarshalIndent.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const marshal = (term, opts) =>
  JSON.parse(rego({ query: `json.marshal_with_options(${term}, ${opts})` }))[0].expressions[0].value;

test('empty options and pretty false answer as json.marshal', () => {
  assert.equal(marshal('[1, {"a": 2}]', '{}'), '[1,{"a":2}]');
  assert.equal(marshal('[1, 2]', '{"pretty": false, "prefix": "NO!", "indent": "BAD!"}'), '[1,2]');
  assert.equal(marshal('"x<y"', '{"pretty": true}'), '"x\\u003cy"');
});

test('pretty defaults: indent or prefix declared turns it on, tab indent', () => {
  assert.equal(marshal('[1, 2]', '{"pretty": true}'), '[\n\t1,\n\t2\n]');
  assert.equal(marshal('[1, 2]', '{"indent": "  "}'), '[\n  1,\n  2\n]');
  assert.equal(marshal('{"foo": "bar", "bar": "baz"}', '{"prefix": "JSON => "}'),
    'JSON => {\nJSON => \t"bar": "baz",\nJSON => \t"foo": "bar"\nJSON => }');
});

test('empty and nested collections', () => {
  assert.equal(marshal('[]', '{"indent": "    ", "prefix": "---"}'), '---[]');
  assert.equal(marshal('{}', '{"pretty": true}'), '{}');
  assert.equal(marshal('[[[]], {"a": {}}]', '{"indent": "  "}'),
    '[\n  [\n    []\n  ],\n  {\n    "a": {}\n  }\n]');
  assert.equal(marshal('{"z", "y"}', '{"indent": " "}'), '[\n "y",\n "z"\n]');
});

test('an unknown option key is refused', () => {
  assert.throws(
    () => rego({ query: 'json.marshal_with_options([], {"include_winning_lottery_numbers": true})', strict: true }),
    (err) => err.code === 'eval_type_error' &&
      err.message.includes('object contained unknown key "include_winning_lottery_numbers"'),
  );
});
