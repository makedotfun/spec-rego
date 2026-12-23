// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, Go's net/url underneath.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('the examples', () => {
  is('urlquery.encode("a=b+1")', '"a%3Db%2B1"');
  is('urlquery.encode("")', '""');
  is('urlquery.decode("a%3Db%2B1")', '"a=b+1"');
  is('urlquery.encode_object({})', '""');
  is('urlquery.encode_object({"a": "b", "c": "d"})', '"a=b&c=d"');
  is('urlquery.encode_object({"a": "c=b+1"})', '"a=c%3Db%2B1"');
  is('urlquery.encode_object({"a": ["b+1", "c+2"]})', '"a=b%2B1&a=c%2B2"');
  is('urlquery.encode_object({"a": {"b+1"}})', '"a=b%2B1"');
  is('urlquery.decode_object("a=value_a1&b=value_b&a=value_a2")',
    '{"a":["value_a1","value_a2"],"b":["value_b"]}');
  is('urlquery.decode_object("a=value_a1&b")', '{"a":["value_a1"],"b":[""]}');
  is('urlquery.decode_object("")', '{}');
});

test('encode and decode: Go QueryEscape and QueryUnescape', () => {
  is('urlquery.encode("a b~c-d_e.f")', '"a+b~c-d_e.f"');
  is('urlquery.encode("/?#[]@!$&\'()*+,;=:%")', '"%2F%3F%23%5B%5D%40%21%24%26%27%28%29%2A%2B%2C%3B%3D%3A%25"');
  is('urlquery.decode("a+b%2Bc%2fd")', '"a b+c/d"');
  is('urlquery.decode("%e4%b8%ad")', '"中"');
  is('urlquery.decode("%ff")', '"�"');
  fails('urlquery.decode("%zz")', 'eval_builtin_error', 'urlquery.decode: invalid URL escape "%zz"');
  fails('urlquery.decode("a%2")', 'eval_builtin_error', 'urlquery.decode: invalid URL escape "%2"');
  fails('urlquery.decode("%")', 'eval_builtin_error', 'urlquery.decode: invalid URL escape "%"');
});

test('encode_object: sorted keys, arrays and sets in order', () => {
  is('urlquery.encode_object({"b": "2", "a": "1"})', '"a=1&b=2"');
  is('urlquery.encode_object({"a": {"y", "x"}})', '"a=x&a=y"');
  is('urlquery.encode_object({"a b": "c d"})', '"a+b=c+d"');
  is('urlquery.encode_object({"a": []})', '""');
  fails('urlquery.encode_object({"a": 1})', 'eval_type_error',
    'urlquery.encode_object: operand 1 values must be string, array[string], or set[string]');
  fails('urlquery.encode_object({"a": [1]})', 'eval_type_error',
    'urlquery.encode_object: operand 1 values must be string, array[string], or set[string]');
});

test('decode_object: ParseQuery edges', () => {
  is('urlquery.decode_object("a=1&&b=2&")', '{"a":["1"],"b":["2"]}');
  is('urlquery.decode_object("=v&a=1")', '{"a":["1"]}');
  is('urlquery.decode_object("a=b=c")', '{"a":["b=c"]}');
  is('urlquery.decode_object("a+b=c+d")', '{"a b":["c d"]}');
  fails('urlquery.decode_object("a=1;b=2")', 'eval_builtin_error',
    'urlquery.decode_object: invalid semicolon separator in query');
  fails('urlquery.decode_object("a=%zz")', 'eval_builtin_error',
    'urlquery.decode_object: invalid URL escape "%zz"');
});

test('a wrong operand type is a type error', () => {
  fails('urlquery.encode(input)', 'eval_type_error',
    'urlquery.encode: operand 1 must be string but got number', '1');
  fails('urlquery.encode_object(input)', 'eval_type_error',
    'urlquery.encode_object: operand 1 must be object but got string', '"a"');
});
