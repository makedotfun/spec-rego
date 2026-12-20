// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, input: '{}', ...options });
const value = (query, options) => JSON.parse(run(query, options))[0].bindings.x;
const marshal = (term, options) => value(`x := json.marshal_with_options(${term}, ${options})`);

function builtinError(query, message, input = '{}') {
  assert.throws(() => run(query, { strict: true, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
    return true;
  });
}

test('no options and pretty false give the compact text', () => {
  assert.equal(marshal('{"b": 1, "a": [1.50, {"z", "y"}]}', '{}'), '{"a":[1.50,["y","z"]],"b":1}');
  assert.equal(marshal('[1, {"a": 2}]', '{"pretty": false}'), '[1,{"a":2}]');
  assert.equal(marshal('"x<y&z"', '{}'), '"x\\u003cy\\u0026z"');
  assert.equal(marshal('{[1]: 2, 3: 4}', '{}'), '{"3":4,"[1]":2}');
});

test('pretty true indents with a tab by default', () => {
  assert.equal(
    marshal('{"a": [1, {"b": 2}], "c": {}}', '{"pretty": true}'),
    '{\n\t"a": [\n\t\t1,\n\t\t{\n\t\t\t"b": 2\n\t\t}\n\t],\n\t"c": {}\n}',
  );
  assert.equal(marshal('[[], {}]', '{"pretty": true}'), '[\n\t[],\n\t{}\n]');
  assert.equal(marshal('{"a", "b"}', '{"pretty": true}'), '[\n\t"a",\n\t"b"\n]');
  assert.equal(marshal('1.50', '{"pretty": true}'), '1.50');
  assert.equal(marshal('null', '{"pretty": true}'), 'null');
});

test('a prefix or an indent alone asks for pretty printing', () => {
  assert.equal(marshal('{"a": 1}', '{"indent": "  "}'), '{\n  "a": 1\n}');
  assert.equal(marshal('{"a": [1]}', '{"prefix": ">> "}'), '>> {\n>> \t"a": [\n>> \t\t1\n>> \t]\n>> }');
  assert.equal(marshal('{"a": 1}', '{"prefix": "", "indent": ""}'), '{\n"a": 1\n}');
  assert.equal(marshal('[1, 2]', '{"indent": "--"}'), '[\n--1,\n--2\n]');
  assert.equal(marshal('1', '{"prefix": ">>"}'), '>>1');
});

test('prefix and indent together, and an explicit pretty wins', () => {
  assert.equal(
    marshal('{"a": {"b": [true, null]}}', '{"pretty": true, "prefix": "|", "indent": "  "}'),
    '|{\n|  "a": {\n|    "b": [\n|      true,\n|      null\n|    ]\n|  }\n|}',
  );
  assert.equal(marshal('{"a": 1}', '{"pretty": false, "prefix": ">>", "indent": "  "}'), '{"a":1}');
  assert.equal(marshal('[1]', '{"pretty": false, "indent": "  "}'), '[1]');
});

test('pretty keeps number text, key order and HTML-safe escapes', () => {
  assert.equal(
    marshal('{[1]: "a<b", "z": 1e3}', '{"indent": " "}'),
    '{\n "[1]": "a\\u003cb",\n "z": 1e3\n}',
  );
  assert.equal(marshal('{"a\\u2028b": "\\u0001"}', '{"pretty": true}'), '{\n\t"a\\u2028b": "\\u0001"\n}');
});

test('bad options are builtin errors in OPA words', () => {
  const name = 'json.marshal_with_options';
  builtinError('x := json.marshal_with_options(1, input.o)', `${name}: operand 2 must be object but got string`, '{"o":"x"}');
  builtinError('x := json.marshal_with_options(1, {"bogus": 1})', `${name}: operand 2 object contained unknown key bogus`);
  builtinError(
    'x := json.marshal_with_options(1, input.o)',
    `${name}: operand 2 key indent failed cast to string: operand 0 must be string but got number`,
    '{"o":{"indent":1}}',
  );
  builtinError(
    'x := json.marshal_with_options(1, input.o)',
    `${name}: operand 2 key prefix failed cast to string: operand 0 must be string but got boolean`,
    '{"o":{"pretty":true,"prefix":false}}',
  );
  builtinError(
    'x := json.marshal_with_options(1, input.o)',
    `${name}: operand 2 key pretty failed cast to bool`,
    '{"o":{"pretty":"yes"}}',
  );
  // Without strict the same refusal only leaves the call undefined.
  assert.equal(run('x := json.marshal_with_options(1, {"bogus": 1})'), '[]');
});
