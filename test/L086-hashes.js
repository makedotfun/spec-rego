// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256. Expected outcomes are OPA v1.23.0's (the RFC 1321 and
// FIPS 180-4 digests of the string's UTF-8 bytes, in lowercase hex).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value, or undefined when the query is undefined.
const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);

test('the empty string and abc', () => {
  is('crypto.md5("")', '"d41d8cd98f00b204e9800998ecf8427e"');
  is('crypto.sha1("")', '"da39a3ee5e6b4b0d3255bfef95601890afd80709"');
  is('crypto.sha256("")', '"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"');
  is('crypto.md5("abc")', '"900150983cd24fb0d6963f7d28e17f72"');
  is('crypto.sha1("abc")', '"a9993e364706816aba3e25717850c26c9cd0d89d"');
  is('crypto.sha256("abc")', '"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"');
});

test('padding boundaries and a longer input', () => {
  is('crypto.md5(input)', '"3b0c8ac703f828b04c6c197006d17218"', JSON.stringify('a'.repeat(56)));
  is('crypto.sha1(input)', '"0098ba824b5c16427bd7a1122a5a442a25ec644d"', JSON.stringify('a'.repeat(64)));
  is('crypto.sha256(input)', '"41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3"',
    JSON.stringify('a'.repeat(1000)));
});

test('the digest is over UTF-8 bytes', () => {
  is('crypto.md5("日本語")', '"00110af8b4393ef3f72c50be5b332bec"');
  is('crypto.sha1("日本語")', '"c12140a0ffb4e56481b4fe0a7a25040c2eafa9ca"');
  is('crypto.sha256("日本語")', '"77710aedc74ecfa33685e33a6c7df5cc83004da1bdcef7fb280f5c2b2e97e0a5"');
});

test('a non-string operand', () => {
  assert.equal(valueOf('crypto.md5(input)', '42'), undefined);
  assert.throws(() => rego({ query: 'x := crypto.md5(input)', input: '42', strict: true }), (err) => {
    assert.equal(err.code, 'eval_type_error');
    assert.equal(err.message, 'crypto.md5: operand 1 must be string but got number');
    return true;
  });
});
