// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url).
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, input: '{}', ...options });
const value = (query, options) => JSON.parse(run(query, options))[0].bindings.x;

function builtinError(query, code, message, input = '{}') {
  assert.throws(() => run(query, { strict: true, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('encode is Go QueryEscape, decode its inverse', () => {
  assert.equal(value('x := urlquery.encode("a=b+1")'), 'a%3Db%2B1');
  assert.equal(value('x := urlquery.encode("a b~c/d")'), 'a+b~c%2Fd');
  assert.equal(value('x := urlquery.encode("")'), '');
  assert.equal(value('x := urlquery.decode("a%3Db%2B1")'), 'a=b+1');
  assert.equal(value('x := urlquery.decode("a+b")'), 'a b');
});

test('encode_object sorts keys and repeats array and set values', () => {
  assert.equal(value('x := urlquery.encode_object({})'), '');
  assert.equal(value('x := urlquery.encode_object({"b": "2", "a": ["1", "0"]})'), 'a=1&a=0&b=2');
  assert.equal(value('x := urlquery.encode_object({"a": {"b+1"}})'), 'a=b%2B1');
  assert.equal(value('x := urlquery.encode_object({"a": []})'), '');
});

test('decode_object gathers values per key in order', () => {
  assert.deepEqual(value('x := urlquery.decode_object("a=value_a1&b=value_b&a=value_a2")'),
    { a: ['value_a1', 'value_a2'], b: ['value_b'] });
  assert.deepEqual(value('x := urlquery.decode_object("a=value_a1&b")'), { a: ['value_a1'], b: [''] });
  assert.deepEqual(value('x := urlquery.decode_object("")'), {});
});

test('bad escapes, semicolons and operand types are builtin errors', () => {
  builtinError('x := urlquery.decode("%zz")', 'eval_builtin_error', 'urlquery.decode: invalid URL escape "%zz"');
  builtinError('x := urlquery.decode_object("a=1;b=2")', 'eval_builtin_error',
    'urlquery.decode_object: invalid semicolon separator in query');
  builtinError('x := urlquery.encode(input.n)', 'eval_type_error',
    'urlquery.encode: operand 1 must be string but got number', '{"n":1}');
  builtinError('x := urlquery.encode_object(input.o)', 'eval_type_error',
    'urlquery.encode_object: operand 1 values must be string, array[string], or set[string]', '{"o":{"a":1}}');
  builtinError('x := urlquery.encode_object(input.o)', 'eval_type_error',
    'urlquery.encode_object: operand 1 must be object but got array', '{"o":[1]}');
});
