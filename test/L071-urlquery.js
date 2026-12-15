// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const run = (q, opts = {}) => JSON.parse(rego({ query: q, ...opts })).map((r) => r.bindings.x);

test('encode is Go QueryEscape', () => {
  assert.deepEqual(run('x = urlquery.encode("a=b+1")'), ['a%3Db%2B1']);
  assert.deepEqual(run('x = urlquery.encode("")'), ['']);
  assert.deepEqual(run('x = urlquery.encode("a b c")'), ['a+b+c']);
  assert.deepEqual(run('x = urlquery.encode("AZaz09-_.~")'), ['AZaz09-_.~']);
  assert.deepEqual(run('x = urlquery.encode("!*\'()")'), ['%21%2A%27%28%29']);
  assert.deepEqual(run('x = urlquery.encode("/?#[]@!$&\'()*+,;=:%")'),
    ['%2F%3F%23%5B%5D%40%21%24%26%27%28%29%2A%2B%2C%3B%3D%3A%25']);
  assert.deepEqual(run('x = urlquery.encode("héllo 😀")'), ['h%C3%A9llo+%F0%9F%98%80']);
  assert.deepEqual(run('x = urlquery.encode("\\u0000\\u001f\\u007f")'), ['%00%1F%7F']);
});

test('decode is Go QueryUnescape', () => {
  assert.deepEqual(run('x = urlquery.decode("a%3Db%2B1")'), ['a=b+1']);
  assert.deepEqual(run('x = urlquery.decode("a+b%20c")'), ['a b c']);
  assert.deepEqual(run('x = urlquery.decode("%2f%2F%C2%AF")'), ['//\u00af']);
  assert.deepEqual(run('x = urlquery.decode("h%C3%A9llo")'), ['héllo']);
  assert.deepEqual(run('x = urlquery.decode("%FF")'), ['�']);
  assert.deepEqual(run('x = urlquery.decode("plain")'), ['plain']);
  assert.deepEqual(run('x = urlquery.decode("")'), ['']);
});

test('bad escapes are undefined, builtin error strict with Go wording', () => {
  for (const bad of ['%zz', '%2', '%', 'a%2g', '%g2']) {
    assert.deepEqual(run(`x = urlquery.decode("${bad}")`), [], bad);
  }
  assert.throws(
    () => run('x = urlquery.decode("%zz")', { strict: true }),
    (e) => e.code === 'eval_builtin_error'
      && e.message === 'urlquery.decode: invalid URL escape "%zz"',
  );
  assert.throws(
    () => run('x = urlquery.decode("ab%2")', { strict: true }),
    (e) => e.message === 'urlquery.decode: invalid URL escape "%2"',
  );
  assert.throws(
    () => run('x = urlquery.encode(input)', { strict: true, input: '1' }),
    (e) => e.code === 'eval_type_error'
      && e.message === 'urlquery.encode: operand 1 must be string but got number',
  );
});

test('encode_object sorts keys, arrays and sets in order', () => {
  assert.deepEqual(run('x = urlquery.encode_object({})'), ['']);
  assert.deepEqual(run('x = urlquery.encode_object({"c": "d", "a": "b"})'), ['a=b&c=d']);
  assert.deepEqual(run('x = urlquery.encode_object({"a": ["b+1", "c 2"]})'),
    ['a=b%2B1&a=c+2']);
  assert.deepEqual(run('x = urlquery.encode_object({"a": {"b+1", "a"}})'), ['a=a&a=b%2B1']);
  assert.deepEqual(run('x = urlquery.encode_object({"a b": "c=d", "": "e"})'),
    ['=e&a+b=c%3Dd']);
  assert.deepEqual(run('x = urlquery.encode_object({"a": []})'), ['']);
  assert.deepEqual(run('x = urlquery.encode_object(input)', { input: '{"b":["1","2"],"a":"x"}' }),
    ['a=x&b=1&b=2']);
  assert.deepEqual(run('x = urlquery.encode_object(input)', { input: '{"a": 1}' }), []);
  assert.deepEqual(run('x = urlquery.encode_object(input)', { input: '{"a": [1]}' }), []);
  assert.deepEqual(run('x = urlquery.encode_object(input)', { input: '[1]' }), []);
});

test('decode_object is Go ParseQuery', () => {
  assert.deepEqual(run('x = urlquery.decode_object("a=value_a1&b=value_b&a=value_a2")'),
    [{ a: ['value_a1', 'value_a2'], b: ['value_b'] }]);
  assert.deepEqual(run('x = urlquery.decode_object("a=value_a1&b")'),
    [{ a: ['value_a1'], b: [''] }]);
  assert.deepEqual(run('x = urlquery.decode_object("")'), [{}]);
  assert.deepEqual(run('x = urlquery.decode_object("a=1&&b=2&")'), [{ a: ['1'], b: ['2'] }]);
  assert.deepEqual(run('x = urlquery.decode_object("=v&a=")'), [{ '': ['v'], a: [''] }]);
  assert.deepEqual(run('x = urlquery.decode_object("a+b=c+d&a%20b=e%3Df")'),
    [{ 'a b': ['c d', 'e=f'] }]);
  assert.deepEqual(run('x = urlquery.decode_object("a=b=c")'), [{ a: ['b=c'] }]);
  assert.deepEqual(run('x = urlquery.decode_object("a=1;b=2")'), []);
  assert.deepEqual(run('x = urlquery.decode_object("a=%zz")'), []);
  assert.throws(
    () => run('x = urlquery.decode_object("a=1;b=2")', { strict: true }),
    (e) => e.code === 'eval_builtin_error'
      && e.message === 'urlquery.decode_object: invalid semicolon separator in query',
  );
  assert.throws(
    () => run('x = urlquery.decode_object("%zz=1")', { strict: true }),
    (e) => e.message === 'urlquery.decode_object: invalid URL escape "%zz"',
  );
});

test('round trips', () => {
  const samples = ['', 'a b+c=d&e', 'héllo 😀', '%2F+', '~~~~', 'a/b?c#d'];
  for (const s of samples) {
    const q = `x = urlquery.decode(urlquery.encode(${JSON.stringify(s)}))`;
    assert.deepEqual(run(q), [s], s);
  }
  assert.deepEqual(
    run('x = urlquery.decode_object(urlquery.encode_object({"a": ["1", "2"], "b": "x y"}))'),
    [{ a: ['1', '2'], b: ['x y'] }],
  );
});
