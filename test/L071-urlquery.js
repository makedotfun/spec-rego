// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, Go's net/url underneath.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, input) => JSON.parse(rego({ query, input: JSON.stringify(input), strict: true }));
const value = (query, input) => run(query, input)[0].bindings.x;

test('encode and decode are Go QueryEscape and QueryUnescape', () => {
  assert.equal(value('x := urlquery.encode(input)', 'a=b+1'), 'a%3Db%2B1');
  assert.equal(value('x := urlquery.encode(input)', 'a b~c/d'), 'a+b~c%2Fd');
  assert.equal(value('x := urlquery.encode(input)', 'é'), '%C3%A9');
  assert.equal(value('x := urlquery.decode(input)', 'a%3Db%2B1'), 'a=b+1');
  assert.equal(value('x := urlquery.decode(input)', 'a+b%20c'), 'a b c');
  assert.equal(value('x := urlquery.decode(input)', '%c3%a9'), 'é');
});

test('a bad escape is Go\u2019s error', () => {
  for (const [text, message] of [
    ['%zz', 'urlquery.decode: invalid URL escape "%zz"'],
    ['a%', 'urlquery.decode: invalid URL escape "%"'],
    ['a%1', 'urlquery.decode: invalid URL escape "%1"'],
  ]) {
    assert.throws(() => run('x := urlquery.decode(input)', text), (err) => {
      assert.deepEqual([err.code, err.message], ['eval_builtin_error', message]);
      return true;
    });
  }
});

test('encode_object sorts keys and repeats array and set values', () => {
  assert.equal(value('x := urlquery.encode_object(input)', {}), '');
  assert.equal(value('x := urlquery.encode_object(input)', { c: 'd', a: 'b' }), 'a=b&c=d');
  assert.equal(value('x := urlquery.encode_object(input)', { a: ['b+1', 'c+2'] }), 'a=b%2B1&a=c%2B2');
});

test('decode_object gathers values per key', () => {
  assert.deepEqual(value('x := urlquery.decode_object(input)', 'a=value_a1&b=value_b&a=value_a2'),
    { a: ['value_a1', 'value_a2'], b: ['value_b'] });
  assert.deepEqual(value('x := urlquery.decode_object(input)', 'a=value_a1&b'),
    { a: ['value_a1'], b: [''] });
  assert.deepEqual(value('x := urlquery.decode_object(input)', ''), {});
  assert.throws(() => run('x := urlquery.decode_object(input)', 'a=1;b=2'), (err) => {
    assert.deepEqual([err.code, err.message],
      ['eval_builtin_error', 'urlquery.decode_object: invalid semicolon separator in query']);
    return true;
  });
});
