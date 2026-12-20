// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const marshal = (term, options) =>
  JSON.parse(rego({ query: `json.marshal_with_options(${term}, ${options})` }))[0].expressions[0].value;

test('compact with no options or pretty false, laid out otherwise', () => {
  assert.equal(marshal('[1, {"b": 2, "a": [3]}]', '{}'), '[1,{"a":[3],"b":2}]');
  assert.equal(marshal('[1, 2]', '{"pretty": false, "prefix": "NO!", "indent": "BAD!"}'), '[1,2]');
  assert.equal(marshal('[1, [2], {}]', '{"indent": ""}'), '[\n1,\n[\n2\n],\n{}\n]');
  assert.equal(marshal('[1]', '{"prefix": ""}'), '[\n\t1\n]');
  assert.equal(marshal('{"foo": "bar", "bar": "baz"}', '{"prefix": "JSON => "}'),
    'JSON => {\nJSON => \t"bar": "baz",\nJSON => \t"foo": "bar"\nJSON => }');
  assert.equal(marshal('[[[[[[[]]]]]]]', '{"indent": "    "}'),
    '[\n    [\n        [\n            [\n                [\n                    [\n                        []\n                    ]\n                ]\n            ]\n        ]\n    ]\n]');
});

test('values encode as json.marshal encodes them', () => {
  assert.equal(marshal('"hi"', '{"prefix": "P", "indent": "  "}'), 'P"hi"');
  assert.equal(marshal('[]', '{"indent": "    ", "prefix": "---"}'), '---[]');
  assert.equal(marshal('{1, 2}', '{"pretty": true}'), '[\n\t1,\n\t2\n]');
  assert.equal(marshal('{"a": {}}', '{"pretty": true}'), '{\n\t"a": {}\n}');
  assert.equal(marshal('{[1]: 2, "[1]": 3}', '{"pretty": true}'), '{\n\t"[1]": 2\n}');
  assert.equal(marshal('[1.50, "x<y&"]', '{"pretty": true}'), '[\n\t1.50,\n\t"x\\u003cy\\u0026"\n]');
});

test('bad options are eval_type_error in OPA words', () => {
  const fails = (options, message) =>
    assert.throws(
      () => rego({ query: `json.marshal_with_options([], ${options})`, strict: true }),
      (e) => e.errors[0].code === 'eval_type_error' && e.errors[0].message === message,
    );
  fails('{"indent": "    ", "include_winning_lottery_numbers": true}',
    'json.marshal_with_options: operand 2 object contained unknown key "include_winning_lottery_numbers"');
});
