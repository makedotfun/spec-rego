// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url) (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's: QueryEscape and QueryUnescape, Values.Encode over an object of strings,
// arrays and sets of strings, and ParseQuery, errors in Go's words.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, input) => {
  const arg = { query: `x := ${expr}`, strict: true };
  if (input !== undefined) arg.input = JSON.stringify(input);
  return JSON.parse(rego(arg)).map((row) => row.bindings.x);
};
const one = (expr, input) => run(expr, input)[0];
const encode = (s) => one(`urlquery.encode(${JSON.stringify(s)})`);
const decode = (s) => one(`urlquery.decode(${JSON.stringify(s)})`);
const encodeObject = (expr, input) => one(`urlquery.encode_object(${expr})`, input);
const decodeObject = (s) => one(`urlquery.decode_object(${JSON.stringify(s)})`);
const fails = (fn, code, message) => assert.throws(fn, (err) => {
  assert.equal(err.code, code);
  assert.equal(err.message, message);
  return true;
});

test('urlquery.encode is Go QueryEscape', () => {
  assert.equal(encode(''), '');
  assert.equal(encode('a=b+1'), 'a%3Db%2B1');
  assert.equal(encode('a b+c'), 'a+b%2Bc');
  assert.equal(encode('AZaz09-_.~'), 'AZaz09-_.~');
  assert.equal(encode("!*'()$&,/:;=?@[]#"), '%21%2A%27%28%29%24%26%2C%2F%3A%3B%3D%3F%40%5B%5D%23');
  assert.equal(encode('"\\<>^`{|}'), '%22%5C%3C%3E%5E%60%7B%7C%7D');
  assert.equal(encode('%'), '%25');
  assert.equal(encode('\n\t'), '%0A%09');
  assert.equal(encode('café'), 'caf%C3%A9');
  assert.equal(encode('\u{1f600}'), '%F0%9F%98%80');
});

test('urlquery.decode is Go QueryUnescape', () => {
  assert.equal(decode(''), '');
  assert.equal(decode('a%3Db%2B1'), 'a=b+1');
  assert.equal(decode('a+b'), 'a b');
  assert.equal(decode('%2b%2B'), '++');
  assert.equal(decode('%20'), ' ');
  assert.equal(decode('%c3%a9'), 'é');
  assert.equal(decode('~%7E'), '~~');
  // Bytes that are no valid UTF-8 read as one U+FFFD each, as Go reads them.
  assert.equal(decode('%FF'), '\ufffd');
  assert.equal(decode('%C3%28'), '\ufffd(');
  assert.equal(decode('%E2%82'), '\ufffd\ufffd');
  assert.equal(decode('%ED%A0%80'), '\ufffd\ufffd\ufffd');
  assert.equal(decode('%C0%AF'), '\ufffd\ufffd');
});

test('urlquery.decode refuses a bad escape in Go\'s words', () => {
  const bad = (s, esc) => fails(() => decode(s), 'eval_builtin_error',
    `urlquery.decode: invalid URL escape ${esc}`);
  bad('%zz', '"%zz"');
  bad('%', '"%"');
  bad('%1', '"%1"');
  bad('%1z', '"%1z"');
  bad('a%', '"%"');
  bad('%%41', '"%%4"');
  // The quoted escape is the '%' and the two bytes after it, quoted as a Go byte string.
  bad('%éx', '"%é"');
  bad('%aé', '"%a\\xc3"');
});

test('urlquery.encode_object is Go Values.Encode', () => {
  assert.equal(encodeObject('{}'), '');
  assert.equal(encodeObject('{"b": "2", "a": "1"}'), 'a=1&b=2');
  assert.equal(encodeObject('{"a b": "c d"}'), 'a+b=c+d');
  assert.equal(encodeObject('{"a": ["b+1", "c+2"]}'), 'a=b%2B1&a=c%2B2');
  assert.equal(encodeObject('{"a": {"y", "x"}}'), 'a=x&a=y');
  assert.equal(encodeObject('{"a": [], "b": "c"}'), 'b=c');
  assert.equal(encodeObject('{"a": set()}'), '');
  assert.equal(encodeObject('{"é": "1", "z": "2"}'), 'z=2&%C3%A9=1');
  assert.equal(encodeObject('{"a": "1", "b": ["2", "3"], "c": {"4"}}'), 'a=1&b=2&b=3&c=4');
});

test('urlquery.encode_object operand errors', () => {
  fails(() => encodeObject('input', 1), 'eval_type_error',
    'urlquery.encode_object: operand 1 must be object but got number');
  fails(() => encodeObject('{input.k: "v"}', { k: 1 }), 'eval_type_error',
    'urlquery.encode_object: operand 1 must be string but got number');
  fails(() => encodeObject('{"a": input.v}', { v: 1 }), 'eval_type_error',
    'urlquery.encode_object: operand 1 must be one of {string, array, set} but got number');
  fails(() => encodeObject('{"a": input.v}', { v: null }), 'eval_type_error',
    'urlquery.encode_object: operand 1 must be one of {string, array, set} but got null');
  fails(() => encodeObject('{"a": ["x", input.v]}', { v: true }), 'eval_type_error',
    'urlquery.encode_object: operand 1 must be array of strings but got array containing boolean');
  fails(() => encodeObject('{"a": {input.v}}', { v: 1 }), 'eval_type_error',
    'urlquery.encode_object: operand 1 must be set of strings but got set containing number');
});

test('urlquery.decode_object is Go ParseQuery', () => {
  assert.deepEqual(decodeObject(''), {});
  assert.deepEqual(decodeObject('a=value_a1&b=value_b&a=value_a2'),
    { a: ['value_a1', 'value_a2'], b: ['value_b'] });
  assert.deepEqual(decodeObject('a=value_a1&b'), { a: ['value_a1'], b: [''] });
  assert.deepEqual(decodeObject('a='), { a: [''] });
  assert.deepEqual(decodeObject('=v'), { '': ['v'] });
  assert.deepEqual(decodeObject('a=b=c'), { a: ['b=c'] });
  assert.deepEqual(decodeObject('a=1&&b=2&'), { a: ['1'], b: ['2'] });
  assert.deepEqual(decodeObject('&'), {});
  assert.deepEqual(decodeObject('a+b=c+d'), { 'a b': ['c d'] });
  assert.deepEqual(decodeObject('a%3Bb=c%3Bd'), { 'a;b': ['c;d'] });
  assert.deepEqual(decodeObject('a=1&%61=2'), { a: ['1', '2'] });
});

test('urlquery.decode_object errors, in Go\'s order', () => {
  const bad = (s, message) => fails(() => decodeObject(s), 'eval_builtin_error',
    `urlquery.decode_object: ${message}`);
  bad('a=1;b=2', 'invalid semicolon separator in query');
  bad(';', 'invalid semicolon separator in query');
  bad('a=%zz', 'invalid URL escape "%zz"');
  bad('%zz=1', 'invalid URL escape "%zz"');
  bad('%zz=%yy', 'invalid URL escape "%zz"');
  bad('%zz=1&%yy=2', 'invalid URL escape "%zz"');
  // A semicolon error replaces an earlier escape error, and is not replaced by a later one.
  bad('%zz=1&a=1;b=2', 'invalid semicolon separator in query');
  bad('a=1;b=2&%zz=1', 'invalid semicolon separator in query');
});

test('operand types, and a builtin error left undefined when not strict', () => {
  fails(() => one('urlquery.encode(input)', 1), 'eval_type_error',
    'urlquery.encode: operand 1 must be string but got number');
  fails(() => one('urlquery.decode(input)', []), 'eval_type_error',
    'urlquery.decode: operand 1 must be string but got array');
  fails(() => one('urlquery.decode_object(input)', {}), 'eval_type_error',
    'urlquery.decode_object: operand 1 must be string but got object');
  assert.equal(rego({ query: 'x := urlquery.decode("%zz")' }), '[]');
  assert.equal(rego({ query: 'x := urlquery.decode_object("a=1;b=2")' }), '[]');
});
