// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const marshal = (term, opts) =>
  JSON.parse(rego({ query: `json.marshal_with_options(${term}, ${opts})` }))[0].expressions[0].value;

test('no options and pretty false are the compact text', () => {
  assert.equal(marshal('[1, {"a": 2}]', '{}'), '[1,{"a":2}]');
  assert.equal(marshal('[1, 2]', '{"pretty": false, "prefix": "NO!", "indent": "BAD!"}'), '[1,2]');
  assert.equal(marshal('"x"', '{"pretty": true}'), '"x"');
});

test('indent and prefix each imply pretty; pretty defaults to a tab', () => {
  assert.equal(marshal('[1, [2]]', '{"indent": "  "}'), '[\n  1,\n  [\n    2\n  ]\n]');
  assert.equal(marshal('{"b": 1, "a": 2}', '{"pretty": true}'), '{\n\t"a": 2,\n\t"b": 1\n}');
  assert.equal(marshal('[1]', '{"prefix": ">> "}'), '>> [\n>> \t1\n>> ]');
  assert.equal(marshal('[]', '{"indent": "    ", "prefix": "---"}'), '---[]');
  assert.equal(marshal('[[]]', '{"indent": "  "}'), '[\n  []\n]');
  assert.equal(marshal('{"a": {}}', '{"indent": "  "}'), '{\n  "a": {}\n}');
});

test('structure inside strings is not laid out', () => {
  assert.equal(marshal('["{[,]:}", "a\\"b"]', '{"indent": " "}'), '[\n "{[,]:}",\n "a\\"b"\n]');
  assert.equal(marshal('{"<k>": "v&v"}', '{"indent": " "}'), '{\n "\\u003ck\\u003e": "v\\u0026v"\n}');
});

test('sets, non-string keys and number text follow json.marshal', () => {
  assert.equal(marshal('{{2, 1}: [1.50]}', '{"indent": "  "}'), '{\n  "[1,2]": [\n    1.50\n  ]\n}');
});

test('an unknown key is OPA\'s operand error', () => {
  assert.throws(
    () => rego({ query: 'json.marshal_with_options([], {"nope": true})', strict: true }),
    (err) => err.code === 'eval_type_error' &&
      err.message === 'json.marshal_with_options: operand 2 object contained unknown key "nope"',
  );
});
