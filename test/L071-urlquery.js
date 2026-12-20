// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's (Go net/url).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, extra = {}) => JSON.parse(
  rego({ query, strict: true, ...extra }),
)[0].expressions[0].value;

const refused = (query, extra = {}) => {
  try {
    rego({ query, strict: true, ...extra });
  } catch (e) {
    return [e.code, e.message];
  }
  return null;
};

test('encode escapes all but the unreserved bytes, a space as +', () => {
  assert.equal(value('urlquery.encode("a b+c/d?e&f=g~h!i*j(k)l\'m")'),
    'a+b%2Bc%2Fd%3Fe%26f%3Dg~h%21i%2Aj%28k%29l%27m');
  assert.equal(value('urlquery.encode("AZaz09-_.~")'), 'AZaz09-_.~');
  assert.equal(value('urlquery.encode("")'), '');
  assert.equal(value('urlquery.encode("é漢字")'), '%C3%A9%E6%BC%A2%E5%AD%97');
});

test('decode unescapes, + as a space, invalid bytes as U+FFFD', () => {
  assert.equal(value('urlquery.decode("a+b%20c%2Bd")'), 'a b c+d');
  assert.equal(value('urlquery.decode("%41%42")'), 'AB');
  assert.equal(value('urlquery.decode("%ff%fe")'), '��');
  assert.equal(value('urlquery.decode("%c3%28")'), '�(');
  assert.equal(value('urlquery.decode("%e6%bc")'), '��');
  assert.equal(value('urlquery.decode("%ed%a0%80")'), '���');
});

test('decode refuses a bad escape with Go\'s message', () => {
  assert.deepEqual(refused('urlquery.decode("%zz")'),
    ['eval_builtin_error', 'urlquery.decode: invalid URL escape "%zz"']);
  assert.deepEqual(refused('urlquery.decode("100%")'),
    ['eval_builtin_error', 'urlquery.decode: invalid URL escape "%"']);
  assert.deepEqual(refused('urlquery.decode("%2G")'),
    ['eval_builtin_error', 'urlquery.decode: invalid URL escape "%2G"']);
});

test('encode_object sorts keys, gathers array and set values, drops empty ones', () => {
  assert.equal(value('urlquery.encode_object({"b": "2", "a": ["1", "0"], "c": {"x", "y"}})'),
    'a=1&a=0&b=2&c=x&c=y');
  assert.equal(value('urlquery.encode_object({"a b": "c d"})'), 'a+b=c+d');
  assert.equal(value('urlquery.encode_object({"a": [], "b": set()})'), '');
  assert.equal(value('urlquery.encode_object({})'), '');
  assert.equal(value('urlquery.encode_object({"é": "1", "z": "2", "a": "3"})'), 'a=3&z=2&%C3%A9=1');
});

test('encode_object refuses a value of the wrong shape at run time', () => {
  assert.deepEqual(refused('urlquery.encode_object(input)', { input: '{"a": 1}' }),
    ['eval_type_error', 'urlquery.encode_object: operand 1 values must be string, array[string], or set[string]']);
  assert.deepEqual(refused('urlquery.encode_object(input)', { input: '{"a": [1]}' }),
    ['eval_type_error', 'urlquery.encode_object: operand 1 values must be string, array[string], or set[string]']);
});

test('decode_object gathers values in the order met', () => {
  assert.deepEqual(value('urlquery.decode_object("a=1&a=2&b&c=&=d&&e=f+g")'),
    { '': ['d'], a: ['1', '2'], b: [''], c: [''], e: ['f g'] });
  assert.deepEqual(value('urlquery.decode_object("a==b&c=d=e")'), { a: ['=b'], c: ['d=e'] });
  assert.deepEqual(value('urlquery.decode_object("")'), {});
});

test('decode_object refuses a semicolon pair over any escape error', () => {
  assert.deepEqual(refused('urlquery.decode_object("a=1;b=2")'),
    ['eval_builtin_error', 'urlquery.decode_object: invalid semicolon separator in query']);
  assert.deepEqual(refused('urlquery.decode_object("%zz=1&a=1;b=2")'),
    ['eval_builtin_error', 'urlquery.decode_object: invalid semicolon separator in query']);
  assert.deepEqual(refused('urlquery.decode_object("a=%zz")'),
    ['eval_builtin_error', 'urlquery.decode_object: invalid URL escape "%zz"']);
});
