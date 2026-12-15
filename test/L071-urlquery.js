// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object as OPA v1.23.0 (Go's net/url):
// byte-wise QueryEscape and QueryUnescape over UTF-8 (invalid bytes read as U+FFFD), Values.Encode and
// ParseQuery with Go's error texts and error precedence.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

function call(query, extra = {}) {
  const rows = JSON.parse(run(query, extra));
  return rows[0].expressions[0].value;
}

function failure(query, extra = {}) {
  try {
    run(query, { ...extra, strict: true });
  } catch (error) {
    return `${error.code} ${error.message}`;
  }
  return 'no error';
}

const quoteText = (text) => JSON.stringify(text);
const encode = (text) => call(`urlquery.encode(${quoteText(text)})`);
const decode = (text) => call(`urlquery.decode(${quoteText(text)})`);
const viaInput = (query, value) => call(query, { input: JSON.stringify(value) });
const failInput = (query, value) => failure(query, { input: JSON.stringify(value) });

test('encode escapes bytes as Go QueryEscape: + for space, unreserved stand, uppercase hex', () => {
  assert.equal(encode('a=b+1'), 'a%3Db%2B1');
  assert.equal(encode(''), '');
  assert.equal(encode('a b&c/d?e#f'), 'a+b%26c%2Fd%3Fe%23f');
  assert.equal(encode("-_.~AZaz09"), '-_.~AZaz09');
  assert.equal(encode("!*'()"), '%21%2A%27%28%29');
  assert.equal(encode('é日😀'), '%C3%A9%E6%97%A5%F0%9F%98%80');
  assert.equal(encode('"\\'), '%22%5C');
});

test('decode turns + into space and %XX into bytes, reading UTF-8 as Go JSON does', () => {
  assert.equal(decode('a+b'), 'a b');
  assert.equal(decode('a%3Db%2B1'), 'a=b+1');
  assert.equal(decode('%7e%2f%2525'), '~/%25');
  assert.equal(decode('%E2%82%AC%f0%9f%98%80'), '€😀');
  assert.equal(decode('%FF%FE'), '\ufffd\ufffd');
  assert.equal(decode('%E2%82'), '\ufffd\ufffd');
  assert.equal(decode('%C0%AF'), '\ufffd\ufffd');
  assert.equal(decode('%ED%A0%80'), '\ufffd\ufffd\ufffd');
});

test('decode refuses a malformed escape with Go EscapeError text', () => {
  assert.equal(failure('urlquery.decode("%zz")'), 'eval_builtin_error urlquery.decode: invalid URL escape "%zz"');
  assert.equal(failure('urlquery.decode("ab%2")'), 'eval_builtin_error urlquery.decode: invalid URL escape "%2"');
  assert.equal(failure('urlquery.decode("ab%")'), 'eval_builtin_error urlquery.decode: invalid URL escape "%"');
  assert.equal(failInput('urlquery.decode(input)', '%é'), 'eval_builtin_error urlquery.decode: invalid URL escape "%é"');
  assert.equal(failInput('urlquery.decode(input)', '%\u00a0'), 'eval_builtin_error urlquery.decode: invalid URL escape "%\\u00a0"');
  assert.equal(failInput('urlquery.decode(input)', '%日'), 'eval_builtin_error urlquery.decode: invalid URL escape "%\\xe6\\x97"');
});

test('without strict a failing builtin leaves the call undefined', () => {
  assert.equal(run('urlquery.decode("%zz")'), '[]');
  assert.equal(run('urlquery.decode_object("a=1;b=2")'), '[]');
  assert.equal(run('urlquery.encode_object(input)', { input: '{"a":1}' }), '[]');
});

test('encode_object encodes strings, arrays and sets in Go Values.Encode order', () => {
  assert.equal(viaInput('urlquery.encode_object(input)', {}), '');
  assert.equal(viaInput('urlquery.encode_object(input)', { b: 'x y', a: ['2', '1'], c: [] }), 'a=2&a=1&b=x+y');
  assert.equal(viaInput('urlquery.encode_object(input)', { a: ['b', 'a', 'b'] }), 'a=b&a=a&a=b');
  assert.equal(call('urlquery.encode_object({"a": {"b+1", "a b", "c"}})'), 'a=a+b&a=b%2B1&a=c');
  assert.equal(call('urlquery.encode_object({"a": "c=b+1", "b": ["d e"]})'), 'a=c%3Db%2B1&b=d+e');
});

test('encode_object turns non-string keys into JSON text and keeps later collisions', () => {
  const withObject = (literal) => {
    const modules = [`package test\nf(x) := x\np := y if { y = urlquery.encode_object(f(${literal})) }`];
    return call('data.test.p', { modules });
  };
  assert.equal(withObject('{1: "x", "1": "y"}'), '1=y');
  assert.equal(withObject('{true: "x", 2: "z"}'), '2=z&true=x');
  assert.equal(withObject('{[1, "a"]: "arr"}'), '%5B1%2C%22a%22%5D=arr');
  assert.equal(withObject('{["x<y&z"]: "v"}'), '%5B%22x%5Cu003cy%5Cu0026z%22%5D=v');
  assert.equal(withObject('{{1: "a", "1": "b"}: "v"}'), '%7B%221%22%3A%22b%22%7D=v');
});

test('encode_object and the scalar builtins use OPA operand type errors', () => {
  assert.equal(failInput('urlquery.encode(input)', 1), 'eval_type_error urlquery.encode: operand 1 must be string but got number');
  assert.equal(failInput('urlquery.decode(input)', []), 'eval_type_error urlquery.decode: operand 1 must be string but got array');
  assert.equal(failInput('urlquery.decode_object(input)', true), 'eval_type_error urlquery.decode_object: operand 1 must be string but got boolean');
  assert.equal(failInput('urlquery.encode_object(input)', null), 'eval_type_error urlquery.encode_object: operand 1 must be object but got null');
  const badValues = 'eval_type_error urlquery.encode_object: operand 1 values must be string, array[string], or set[string]';
  assert.equal(failInput('urlquery.encode_object(input)', { a: 1 }), badValues);
  assert.equal(failInput('urlquery.encode_object(input)', { a: ['x', 2] }), badValues);
  assert.equal(failInput('urlquery.encode_object(input)', { a: { b: 'c' } }), badValues);
});

test('decode_object parses a query as Go ParseQuery', () => {
  assert.deepEqual(viaInput('urlquery.decode_object(input)', ''), {});
  assert.deepEqual(
    viaInput('urlquery.decode_object(input)', 'a=value_a1&b&a=value_a2&c=x+y%2Bz&d=1=2'),
    { a: ['value_a1', 'value_a2'], b: [''], c: ['x y+z'], d: ['1=2'] },
  );
  assert.deepEqual(viaInput('urlquery.decode_object(input)', '&&a=1&&&b='), { a: ['1'], b: [''] });
  assert.deepEqual(viaInput('urlquery.decode_object(input)', '=v&k='), { '': ['v'], k: [''] });
  assert.deepEqual(
    viaInput('urlquery.decode_object(input)', 'k=%FF&m=%E2%82&n=%E2%82%AC&%61=x'),
    { k: ['\ufffd'], m: ['\ufffd\ufffd'], n: ['€'], a: ['x'] },
  );
});

test('decode_object reports Go ParseQuery errors with its precedence', () => {
  const semi = 'eval_builtin_error urlquery.decode_object: invalid semicolon separator in query';
  assert.equal(failInput('urlquery.decode_object(input)', 'a=1;b=2'), semi);
  assert.equal(failInput('urlquery.decode_object(input)', 'a=%zz&b=%gg'), 'eval_builtin_error urlquery.decode_object: invalid URL escape "%zz"');
  assert.equal(failInput('urlquery.decode_object(input)', 'a=%zz&b=1;c=2'), semi);
  assert.equal(failInput('urlquery.decode_object(input)', '%zz=1&a=1;b=2'), semi);
  assert.equal(failInput('urlquery.decode_object(input)', 'a=%zz;b=1'), semi);
  assert.equal(failInput('urlquery.decode_object(input)', 'a=1&b=%2'), 'eval_builtin_error urlquery.decode_object: invalid URL escape "%2"');
  assert.equal(failInput('urlquery.decode_object(input)', 'a=1&b=%'), 'eval_builtin_error urlquery.decode_object: invalid URL escape "%"');
});

test('decode_object refuses more than 10000 parameters', () => {
  const many = (count) => Array(count).fill('a').join('&');
  assert.equal(viaInput('count(urlquery.decode_object(input).a)', many(10000)), 10000);
  assert.equal(
    failInput('count(urlquery.decode_object(input))', many(10001)),
    'eval_builtin_error urlquery.decode_object: number of URL query parameters exceeded limit',
  );
});
