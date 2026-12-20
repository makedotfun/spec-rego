// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const marshal = (term, options) => JSON.parse(
  rego({ query: `json.marshal_with_options(${term}, ${options})`, strict: true }),
)[0].expressions[0].value;

test('no options and pretty false write the compact text', () => {
  assert.equal(marshal('[1, {"b": 2, "a": 1}]', '{}'), '[1,{"a":1,"b":2}]');
  assert.equal(marshal('[1, 2]', '{"pretty": false, "prefix": "NO!", "indent": "BAD!"}'), '[1,2]');
});

test('pretty lays out with a tab indent; a prefix or indent alone turns it on', () => {
  assert.equal(marshal('[1, [2]]', '{"pretty": true}'), '[\n\t1,\n\t[\n\t\t2\n\t]\n]');
  assert.equal(marshal('{"foo": "bar", "bar": "baz"}', '{"prefix": "JSON => "}'),
    'JSON => {\nJSON => \t"bar": "baz",\nJSON => \t"foo": "bar"\nJSON => }');
  assert.equal(marshal('[1, 2]', '{"indent": "  "}'), '[\n  1,\n  2\n]');
  assert.equal(marshal('[[1]]', '{"pretty": true, "indent": ""}'), '[\n[\n1\n]\n]');
});

test('empty containers and scalars stay inline, behind the prefix', () => {
  assert.equal(marshal('[]', '{"indent": "    ", "prefix": "---"}'), '---[]');
  assert.equal(marshal('{"a": {}}', '{"pretty": true}'), '{\n\t"a": {}\n}');
  assert.equal(marshal('"hi"', '{"prefix": "--"}'), '--"hi"');
  assert.equal(marshal('null', '{"prefix": "--"}'), '--null');
});

test('sets, non-string keys, number text and HTML escapes match json.marshal', () => {
  assert.equal(marshal('{3, 1, 2}', '{"pretty": true}'), '[\n\t1,\n\t2,\n\t3\n]');
  assert.equal(marshal('{[1]: {"a": 1}}', '{"pretty": true}'), '{\n\t"[1]": {\n\t\t"a": 1\n\t}\n}');
  assert.equal(marshal('[1.50, 1e3]', '{"pretty": true}'), '[\n\t1.50,\n\t1e3\n]');
  assert.equal(marshal('{"a": "<b>&"}', '{"pretty": true}'), '{\n\t"a": "\\u003cb\\u003e\\u0026"\n}');
});

test('an options object OPA refuses is refused with its message', () => {
  const refused = (options, input) => {
    try {
      rego({
        query: `json.marshal_with_options([1], ${options})`,
        strict: true,
        ...(input === undefined ? {} : { input: JSON.stringify(input) }),
      });
    } catch (e) {
      return [e.code, e.message];
    }
    throw new Error('not refused');
  };
  assert.deepEqual(refused('{"bogus": 1}'),
    ['eval_type_error', 'json.marshal_with_options: operand 2 object contained unknown key "bogus"']);
  assert.deepEqual(refused('{"zzz": 1, "aaa": 2}'),
    ['eval_type_error', 'json.marshal_with_options: operand 2 object contained unknown key "aaa"']);
  assert.deepEqual(refused('input', { pretty: 'yes' }),
    ['eval_type_error', 'json.marshal_with_options: operand 2 key "pretty" failed cast to bool']);
  assert.deepEqual(refused('input', { prefix: 1 }),
    ['eval_type_error',
      'json.marshal_with_options: operand 2 key "prefix" failed cast to string: operand 0 must be string but got number']);
  assert.deepEqual(refused('input', 'x'),
    ['eval_type_error', 'json.marshal_with_options: operand 2 must be object but got string']);
});
