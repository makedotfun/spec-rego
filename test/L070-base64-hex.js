// L070-base64-hex: base64, base64url and hex builtins. Expected outcomes are OPA v1.23.0's (Go's
// encoding/base64 and encoding/hex, and OPA's own base64url padding correction and base64.is_valid):
// padded and unpadded base64url both decode, \r and \n are skipped by a decoder, bad data reports
// Go's byte offset, and decoded bytes that are no well-formed UTF-8 read back as one U+FFFD a byte.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { base64UrlDecode } from '../src/builtins/base64-hex.js';

const value = (query, extra = {}) =>
  JSON.parse(rego({ query: `x := ${query}`, ...extra })).map((row) => row.bindings.x);
const fails = (query, message) => {
  assert.deepEqual(value(query), [], `${query} loose`);
  assert.throws(
    () => rego({ query: `x := ${query}`, strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === message,
    query,
  );
};

test('encode and decode round-trip, standard and url alphabets', () => {
  assert.deepEqual(value('base64.encode("hello")'), ['aGVsbG8=']);
  assert.deepEqual(value('base64.encode("subjects?_d")'), ['c3ViamVjdHM/X2Q=']);
  assert.deepEqual(value('base64.decode("c3ViamVjdHM/X2Q=")'), ['subjects?_d']);
  assert.deepEqual(value('base64url.encode("<<???>>")'), ['PDw_Pz8-Pg==']);
  assert.deepEqual(value('base64url.encode_no_pad("<<???>>")'), ['PDw_Pz8-Pg']);
  assert.deepEqual(value('base64url.decode("PDw_Pz8-Pg==")'), ['<<???>>']);
  assert.deepEqual(value('base64url.decode("PDw_Pz8-Pg")'), ['<<???>>']);
  assert.deepEqual(value('base64.encode("")'), ['']);
  assert.deepEqual(value('base64.decode("")'), ['']);
  assert.deepEqual(value('base64.encode("caf\\u00e9 \\u65e5\\u672c")'), ['Y2Fmw6kg5pel5pys']);
});

test('a decoder skips newlines and nothing else', () => {
  assert.deepEqual(value('base64.decode("aGVs\\r\\nbG8=")'), ['hello']);
  fails('base64.decode("aGVs bG8=")', 'base64.decode: illegal base64 data at input byte 4');
});

test('bad base64 reports the byte offset Go reports', () => {
  fails('base64.decode("aGk")', 'base64.decode: illegal base64 data at input byte 0');
  fails('base64.decode("SGVsbG8")', 'base64.decode: illegal base64 data at input byte 4');
  fails('base64.decode("aGk=!!")', 'base64.decode: illegal base64 data at input byte 4');
  fails('base64.decode("PDw_Pz8-Pg==")', 'base64.decode: illegal base64 data at input byte 3');
  fails('base64.decode("YQ=")', 'base64.decode: illegal base64 data at input byte 3');
  fails('base64.decode("YQ=\\n")', 'base64.decode: illegal base64 data at input byte 4');
  fails('base64.decode("YQ=Y")', 'base64.decode: illegal base64 data at input byte 2');
  fails('base64.decode("YQ=\\nY")', 'base64.decode: illegal base64 data at input byte 3');
  fails('base64.decode("a\\nGk")', 'base64.decode: illegal base64 data at input byte 1');
  fails('base64.decode("aGk\\n")', 'base64.decode: illegal base64 data at input byte 1');
  fails('base64.decode("=YWI")', 'base64.decode: illegal base64 data at input byte 0');
  fails('base64.decode("Y=WI")', 'base64.decode: illegal base64 data at input byte 1');
  assert.deepEqual(value('base64.decode("YQ=\\n=")'), ['a']);
  assert.deepEqual(value('base64.decode("YWI=\\r\\n")'), ['ab']);
  assert.deepEqual(value('base64.decode("\\n\\r")'), ['']);
});

test('base64url.decode pads by byte length, as OPA does', () => {
  assert.deepEqual(value('base64url.decode("YQ")'), ['a']);
  assert.deepEqual(value('base64url.decode("YWI")'), ['ab']);
  assert.deepEqual(value('base64url.decode("")'), ['']);
  fails('base64url.decode("a")', 'base64url.decode: illegal base64url string: a');
  fails('base64url.decode("aGVsbG8=\\n")', 'base64url.decode: illegal base64url string: aGVsbG8=\n');
  fails('base64url.decode("aGVsbG8\\n")', 'base64url.decode: illegal base64 data at input byte 5');
  fails('base64url.decode("aGVs\\nbG8")', 'base64url.decode: illegal base64 data at input byte 5');
  fails('base64url.decode("YQ=")', 'base64url.decode: illegal base64 data at input byte 3');
  fails('base64url.decode("PDw/Pz8+Pg==")', 'base64url.decode: illegal base64 data at input byte 3');
});

test('base64.is_valid', () => {
  assert.deepEqual(value('base64.is_valid("aGVsbG8=")'), [true]);
  assert.deepEqual(value('base64.is_valid("")'), [true]);
  assert.deepEqual(value('base64.is_valid("abc")'), [false]);
  assert.deepEqual(value('base64.is_valid("aGVsbG8")'), [false]);
  assert.deepEqual(value('base64.is_valid("{\'not\':\'base64\'}")'), [false]);
  assert.deepEqual(value('base64.is_valid("aGVs\\nbG8=")'), [true]);
  assert.deepEqual(value('base64.is_valid("\\n")'), [true]);
  assert.deepEqual(value('base64.is_valid("YQ=\\n=")'), [true]);
  assert.deepEqual(value('base64.is_valid("YQ=")'), [false]);
  for (const input of ['1', 'true', 'null', '[]', '{}', '["YWI="]']) {
    assert.deepEqual(value('base64.is_valid(input)', { input }), [false], input);
    assert.deepEqual(value('base64.is_valid(input)', { input, strict: true }), [false], input);
  }
});

test('hex encode and decode', () => {
  assert.deepEqual(value('hex.encode("lorem ipsum")'), ['6c6f72656d20697073756d']);
  assert.deepEqual(value('hex.decode("6C6F72656D")'), ['lorem']);
  fails('hex.decode("fghijkl")', "hex.decode: encoding/hex: invalid byte: U+0067 'g'");
  fails('hex.decode("abc")', 'hex.decode: encoding/hex: odd length hex string');
  fails('hex.decode("abx")', "hex.decode: encoding/hex: invalid byte: U+0078 'x'");
  fails('hex.decode("x")', "hex.decode: encoding/hex: invalid byte: U+0078 'x'");
  fails('hex.decode("\\u00e9")', "hex.decode: encoding/hex: invalid byte: U+00C3 '\u00c3'");
  fails('hex.decode("\\u0000")', 'hex.decode: encoding/hex: invalid byte: U+0000');
  assert.deepEqual(value('hex.decode("")'), ['']);
  assert.deepEqual(value('hex.encode("")'), ['']);
  assert.deepEqual(value('hex.encode("caf\\u00e9")'), ['636166c3a9']);
});

test('decoded bytes that are no well-formed UTF-8 read as U+FFFD a byte', () => {
  assert.deepEqual(value('count(base64.decode("/w=="))'), [1]);
  assert.deepEqual(value('count(hex.decode("fffe"))'), [2]);
});

test('a non-string operand is a type error', () => {
  assert.deepEqual(value('base64.encode(input)', { input: '1' }), []);
  assert.throws(
    () => rego({ query: 'x := base64.encode(input)', input: '1', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'base64.encode: operand 1 must be string but got number',
  );
});

test('base64UrlDecode export: padded or not, null on bad data', () => {
  assert.deepEqual([...base64UrlDecode('aGVsbG8=')], [...'hello'].map((c) => c.charCodeAt(0)));
  assert.deepEqual([...base64UrlDecode('aGVsbG8')], [...'hello'].map((c) => c.charCodeAt(0)));
  assert.equal(base64UrlDecode('a'), null);
  assert.equal(base64UrlDecode('aGVsbG8!'), null);
  assert.equal(base64UrlDecode('aGVsbG8=\n'), null);
  assert.equal(base64UrlDecode('aGVsbG8\n'), null);
});
