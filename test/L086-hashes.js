// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's: the digest of the string's UTF-8 bytes as lower-case hex, and a wrong operand
// an eval_type_error that strict mode raises and non-strict mode leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('the three digests of known strings', () => {
  assert.deepEqual(bound('x := crypto.md5("lorem ipsum")'), ['80a751fde577028640c419000e33eba6']);
  assert.deepEqual(bound('x := crypto.sha1("lorem ipsum")'), ['bfb7759a67daeb65410490b4d98bb9da7d1ea2ce']);
  assert.deepEqual(bound('x := crypto.sha256("lorem ipsum")'),
    ['5e2bf57d3f40c4b6df69daf1936cb766f832374b4fc0259a7cbff06e2f70f269']);
  assert.deepEqual(bound('x := crypto.md5("")'), ['d41d8cd98f00b204e9800998ecf8427e']);
  assert.deepEqual(bound('x := crypto.sha1("")'), ['da39a3ee5e6b4b0d3255bfef95601890afd80709']);
  assert.deepEqual(bound('x := crypto.sha256("")'),
    ['e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855']);
  assert.deepEqual(bound('x := crypto.sha256("abc")'),
    ['ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad']);
});

test('multi-block and non-ASCII input hash their UTF-8 bytes', () => {
  const long = 'a'.repeat(1000);
  assert.deepEqual(bound(`x := crypto.md5("${long}")`), ['cabe45dcc9ae5b66ba86600cca6b8ba8']);
  assert.deepEqual(bound(`x := crypto.sha1("${long}")`), ['291e9a6c66994949b57ba5e650361e98fc36b1ba']);
  assert.deepEqual(bound(`x := crypto.sha256("${long}")`),
    ['41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3']);
  assert.deepEqual(bound('x := crypto.md5("日本語")'), ['00110af8b4393ef3f72c50be5b332bec']);
  assert.deepEqual(bound('crypto.sha256("hello", x)'), ['2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824']);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  for (const name of ['crypto.md5', 'crypto.sha1', 'crypto.sha256']) {
    assert.deepEqual(bound(`x := ${name}(input.foo)`, { input: '{"foo":5}' }), []);
    assert.throws(() => rego({ query: `x := ${name}(input.foo)`, input: '{"foo":5}', strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message: `${name}: operand 1 must be string but got number`,
    });
  }
});
