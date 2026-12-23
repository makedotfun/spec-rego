// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256, and the exported digest(algorithm, bytes).
// Expected digests are the RFC 1321 / FIPS 180-4 test vectors and OPA v1.23.0's answers.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digest } from '../src/builtins/hashes.js';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, input: '{}', ...options });
const value = (query, options) => JSON.parse(run(query, options))[0].bindings.x;
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
// The boundary and long-message texts are all 'a', so their bytes are their char codes.
const ofText = (algorithm, text) => hex(digest(algorithm, Uint8Array.from(text, (ch) => ch.charCodeAt(0))));

test('the three hash the string to lowercase hex', () => {
  assert.equal(value('x := crypto.md5("lorem ipsum")'), '80a751fde577028640c419000e33eba6');
  assert.equal(value('x := crypto.sha1("lorem ipsum")'), 'bfb7759a67daeb65410490b4d98bb9da7d1ea2ce');
  assert.equal(value('x := crypto.sha256("lorem ipsum")'),
    '5e2bf57d3f40c4b6df69daf1936cb766f832374b4fc0259a7cbff06e2f70f269');
  assert.equal(value('x := crypto.md5("")'), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(value('x := crypto.sha1("")'), 'da39a3ee5e6b4b0d3255bfef95601890afd80709');
  assert.equal(value('x := crypto.sha256("")'),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(value('x := crypto.md5("abc")'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(value('x := crypto.sha1("abc")'), 'a9993e364706816aba3e25717850c26c9cd0d89d');
  assert.equal(value('x := crypto.sha256("abc")'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('the padding boundary: 55 bytes fit one block, 56 spill to two', () => {
  const boundary = [
    [55, 'ef1772b6dff9a122358552954ad0df65', 'c1c8bbdc22796e28c0e15163d20899b65621d65a',
      '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
    [56, '3b0c8ac703f828b04c6c197006d17218', 'c2db330f6083854c99d4b5bfb6e8f29f201be699',
      'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a'],
    [64, '014842d480b571495a4a0363793f7367', '0098ba824b5c16427bd7a1122a5a442a25ec644d',
      'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'],
    [65, 'c743a45e0d2e6a95cb859adae0248435', '11655326c708d70319be2610e8a57d9a5b959d3b',
      '635361c48bb9eab14198e76ea8ab7f1a41685d6ad62aa9146d301d4f17eb0ae0'],
  ];
  for (const [n, md5, sha1, sha256] of boundary) {
    assert.equal(ofText('md5', 'a'.repeat(n)), md5);
    assert.equal(ofText('sha1', 'a'.repeat(n)), sha1);
    assert.equal(ofText('sha256', 'a'.repeat(n)), sha256);
  }
});

test('a million bytes: the NIST long-message vectors', () => {
  assert.equal(ofText('md5', 'a'.repeat(1000000)), '7707d6ae4e027c70eea2a935c2296f21');
  assert.equal(ofText('sha1', 'a'.repeat(1000000)), '34aa973cd4c4daa4f61eeb2bdbad27316534016f');
  assert.equal(ofText('sha256', 'a'.repeat(1000000)),
    'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
});

test('the string is hashed as its UTF-8 bytes', () => {
  // é is c3 a9, U+1F600 is f0 9f 98 80, and a lone surrogate reads as U+FFFD, ef bf bd, as Go reads it.
  assert.equal(value('x := crypto.sha256("\\u00e9")'), hex(digest('sha256', new Uint8Array([0xc3, 0xa9]))));
  assert.equal(value('x := crypto.md5("\\ud83d\\ude00")'),
    hex(digest('md5', new Uint8Array([0xf0, 0x9f, 0x98, 0x80]))));
  assert.equal(value('x := crypto.sha1("\\ud800")'), hex(digest('sha1', new Uint8Array([0xef, 0xbf, 0xbd]))));
  assert.equal(value('x := crypto.sha256(input.s)', { input: '{"s":"\\ud800"}' }),
    hex(digest('sha256', new Uint8Array([0xef, 0xbf, 0xbd]))));
});

test('digest answers a Uint8Array of the digest length, and refuses another algorithm', () => {
  assert.equal(digest('md5', new Uint8Array()).length, 16);
  assert.equal(digest('sha1', new Uint8Array()).length, 20);
  assert.equal(digest('sha256', new Uint8Array()).length, 32);
  assert.ok(digest('md5', new Uint8Array([0, 255, 128])) instanceof Uint8Array);
  assert.throws(() => digest('sha512', new Uint8Array()), /no digest algorithm sha512/);
});

test('a non-string operand is a builtin error, undefined without strict', () => {
  assert.equal(run('x := crypto.md5(input.missing)'), '[]');
  assert.equal(run('x := crypto.md5(input.n)', { input: '{"n":1}' }), '[]');
  assert.throws(() => run('x := crypto.sha256(1)'), (err) => {
    assert.deepEqual([err.name, err.code], ['RegoError', 'rego_type_error']);
    return true;
  });
  assert.throws(() => run('x := crypto.md5(input.n)', { input: '{"n":1}', strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message],
      ['RegoError', 'eval_type_error', 'crypto.md5: operand 1 must be string but got number']);
    return true;
  });
  assert.throws(() => run('x := crypto.sha1(input.b)', { input: '{"b":true}', strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message],
      ['RegoError', 'eval_type_error', 'crypto.sha1: operand 1 must be string but got boolean']);
    return true;
  });
});
