// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, which are Go's net/url.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, strict = false) => {
  const rows = JSON.parse(rego({ query, strict }));
  return rows.length === 0 ? undefined : rows[0].bindings?.x;
};

test('encode escapes a query component', () => {
  assert.equal(value('x := urlquery.encode("a=b+1")'), 'a%3Db%2B1');
  assert.equal(value('x := urlquery.encode("")'), '');
  assert.equal(value('x := urlquery.encode("abc-_.~")'), 'abc-_.~');
  assert.equal(value('x := urlquery.encode("a b")'), 'a+b');
  assert.equal(value('x := urlquery.encode("a&b=c")'), 'a%26b%3Dc');
  assert.equal(value('x := urlquery.encode("/path?q")'), '%2Fpath%3Fq');
  assert.equal(value('x := urlquery.encode("é")'), '%C3%A9');
  assert.equal(value('x := urlquery.encode("日本")'), '%E6%97%A5%E6%9C%AC');
});

test('decode undoes a query component', () => {
  assert.equal(value('x := urlquery.decode("a%3Db%2B1")'), 'a=b+1');
  assert.equal(value('x := urlquery.decode("")'), '');
  assert.equal(value('x := urlquery.decode("a+b")'), 'a b');
  assert.equal(value('x := urlquery.decode("%C3%A9")'), 'é');
  assert.equal(value('x := urlquery.decode("abc-_.~")'), 'abc-_.~');
});

test('encode then decode answers the same string', () => {
  for (const text of ['a=b+1', 'a b', 'x/y?z', 'é日本', '', '100%']) {
    assert.equal(value(`x := urlquery.decode(urlquery.encode(${JSON.stringify(text)}))`), text, text);
  }
});

test('encode_object sorts its keys and repeats an array value', () => {
  assert.equal(value('x := urlquery.encode_object({})'), '');
  assert.equal(value('x := urlquery.encode_object({"a": "b", "c": "d"})'), 'a=b&c=d');
  assert.equal(value('x := urlquery.encode_object({"c": "d", "a": "b"})'), 'a=b&c=d');
  assert.equal(value('x := urlquery.encode_object({"a": "c=b+1"})'), 'a=c%3Db%2B1');
  assert.equal(value('x := urlquery.encode_object({"a": ["b+1", "c+2"]})'), 'a=b%2B1&a=c%2B2');
  assert.equal(value('x := urlquery.encode_object({"a": {"c+2", "b+1"}})'), 'a=b%2B1&a=c%2B2');
});

test('decode_object keeps every value of a key', () => {
  const object = (query) => JSON.stringify(value(query));
  assert.equal(
    object('x := urlquery.decode_object("a=value_a1&b=value_b&a=value_a2")'),
    JSON.stringify({ a: ['value_a1', 'value_a2'], b: ['value_b'] }),
  );
  assert.equal(object('x := urlquery.decode_object("a=value_a1&b")'), JSON.stringify({ a: ['value_a1'], b: [''] }));
  assert.equal(object('x := urlquery.decode_object("")'), '{}');
  assert.equal(object('x := urlquery.decode_object("a=1&a=2&a=3")'), JSON.stringify({ a: ['1', '2', '3'] }));
});

test('an object round-trips through encode_object and decode_object', () => {
  const query = 'x := urlquery.decode_object(urlquery.encode_object({"b": ["2", "3"], "a": "1"}))';
  assert.equal(JSON.stringify(value(query)), JSON.stringify({ a: ['1'], b: ['2', '3'] }));
});

test('a bad escape is undefined unless strict', () => {
  assert.equal(value('x := urlquery.decode("%zz")'), undefined);
  assert.equal(value('x := urlquery.decode("%2")'), undefined);
  assert.equal(value('x := urlquery.decode_object("a=%zz")'), undefined);
});
