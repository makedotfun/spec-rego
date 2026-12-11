// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 (DESIGN.md "Leaves"). Expected digests are the
// published test vectors (RFC 1321, FIPS 180-4) and OPA v1.23.0's answers for the same strings: the digest
// of the string's UTF-8 bytes, as lowercase hex.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { digest } from '../src/builtins/hashes.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query) => JSON.parse(run(query))[0].expressions[0].value;

// [input, md5, sha1, sha256]
const VECTORS = [
  ['', 'd41d8cd98f00b204e9800998ecf8427e', 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', '900150983cd24fb0d6963f7d28e17f72', 'a9993e364706816aba3e25717850c26c9cd0d89d',
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['lorem ipsum', '80a751fde577028640c419000e33eba6', 'bfb7759a67daeb65410490b4d98bb9da7d1ea2ce',
    '5e2bf57d3f40c4b6df69daf1936cb766f832374b4fc0259a7cbff06e2f70f269'],
  ['敏总', '1e09b4a7672721f6010f30c7d0252dad', 'b94da0d370fc95c938d441bd170132be5288bca5',
    '8c2eb9b90c3f5104d1019fcef9ea6a39c665ca72d569338503b299f8e2230911'],
];

test('the three digests of known strings', () => {
  for (const [input, md5, sha1, sha256] of VECTORS) {
    const quoted = JSON.stringify(input);
    assert.equal(value(`crypto.md5(${quoted})`), md5, input);
    assert.equal(value(`crypto.sha1(${quoted})`), sha1, input);
    assert.equal(value(`crypto.sha256(${quoted})`), sha256, input);
  }
});

test('padding boundaries and a long input', () => {
  const cases = [
    [55, 'ef1772b6dff9a122358552954ad0df65', 'c1c8bbdc22796e28c0e15163d20899b65621d65a',
      '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
    [56, '3b0c8ac703f828b04c6c197006d17218', 'c2db330f6083854c99d4b5bfb6e8f29f201be699',
      'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a'],
    [64, '014842d480b571495a4a0363793f7367', '0098ba824b5c16427bd7a1122a5a442a25ec644d',
      'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'],
    [119, '8a7bd0732ed6a28ce75f6dabc90e1613', 'ee971065aaa017e0632a8ca6c77bb3bf8b1dfc56',
      '31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb'],
    [120, '5f61c0ccad4cac44c75ff505e1f1e537', 'f34c1488385346a55709ba056ddd08280dd4c6d6',
      '2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c'],
    [1000000, '7707d6ae4e027c70eea2a935c2296f21', '34aa973cd4c4daa4f61eeb2bdbad27316534016f',
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
  ];
  for (const [n, md5, sha1, sha256] of cases) {
    const input = JSON.stringify('a'.repeat(n));
    assert.equal(value(`crypto.md5(${input})`), md5, `md5 ${n}`);
    assert.equal(value(`crypto.sha1(${input})`), sha1, `sha1 ${n}`);
    assert.equal(value(`crypto.sha256(${input})`), sha256, `sha256 ${n}`);
  }
});

test('the output argument form, and digest() raw bytes', () => {
  assert.equal(
    run('crypto.sha256("abc", x)'),
    '[{"bindings":{"x":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"},'
      + '"expressions":[{"text":"crypto.sha256(\\"abc\\", x)","value":true}]}]',
  );
  assert.deepEqual([...digest('md5', new Uint8Array())],
    [0xd4, 0x1d, 0x8c, 0xd9, 0x8f, 0x00, 0xb2, 0x04, 0xe9, 0x80, 0x09, 0x98, 0xec, 0xf8, 0x42, 0x7e]);
  assert.equal(digest('sha1', new Uint8Array([0x61])).length, 20);
  assert.equal(digest('sha256', new Uint8Array([0x61])).length, 32);
});

test('a non-string operand is a builtin type error', () => {
  assert.equal(run('crypto.md5(1)'), '[]');
  assert.throws(() => run('crypto.md5(1)', { strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message],
      ['RegoError', 'eval_type_error', 'crypto.md5: operand 1 must be string but got number']);
    return true;
  });
});
