// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256. Expected digests are OPA v1.23.0's (the standard
// test vectors and the examples/ conversions), each row [md5, sha1, sha256] of one input string.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digest } from '../src/builtins/hashes.js';
import { rego } from '../src/index.js';

const valueOf = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].expressions[0].value;
const hashesOf = (s) => ['crypto.md5', 'crypto.sha1', 'crypto.sha256'].map((name) => valueOf(`${name}(input.s)`, { input: JSON.stringify({ s }) }));

test('the empty string and abc', () => {
  assert.deepEqual(hashesOf(''), [
    'd41d8cd98f00b204e9800998ecf8427e',
    'da39a3ee5e6b4b0d3255bfef95601890afd80709',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  ]);
  assert.deepEqual(hashesOf('abc'), [
    '900150983cd24fb0d6963f7d28e17f72',
    'a9993e364706816aba3e25717850c26c9cd0d89d',
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  ]);
});

test('lorem ipsum, the examples/ input', () => {
  assert.deepEqual(hashesOf('lorem ipsum'), [
    '80a751fde577028640c419000e33eba6',
    'bfb7759a67daeb65410490b4d98bb9da7d1ea2ce',
    '5e2bf57d3f40c4b6df69daf1936cb766f832374b4fc0259a7cbff06e2f70f269',
  ]);
});

test('padding boundaries: 55, 56, 64, 119 and 120 bytes, and a long string', () => {
  const rows = [
    [55, 'ef1772b6dff9a122358552954ad0df65', 'c1c8bbdc22796e28c0e15163d20899b65621d65a', '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
    [56, '3b0c8ac703f828b04c6c197006d17218', 'c2db330f6083854c99d4b5bfb6e8f29f201be699', 'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a'],
    [64, '014842d480b571495a4a0363793f7367', '0098ba824b5c16427bd7a1122a5a442a25ec644d', 'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'],
    [119, '8a7bd0732ed6a28ce75f6dabc90e1613', 'ee971065aaa017e0632a8ca6c77bb3bf8b1dfc56', '31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb'],
    [120, '5f61c0ccad4cac44c75ff505e1f1e537', 'f34c1488385346a55709ba056ddd08280dd4c6d6', '2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c'],
    [1000, 'cabe45dcc9ae5b66ba86600cca6b8ba8', '291e9a6c66994949b57ba5e650361e98fc36b1ba', '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3'],
  ];
  for (const [n, ...expected] of rows) assert.deepEqual(hashesOf('a'.repeat(n)), expected, `${n} bytes`);
});

test('UTF-8: Chinese, emoji, accents, NUL and the replacement character', () => {
  assert.deepEqual(hashesOf('中文测试'), [
    '089b4943ea034acfa445d050c7913e55',
    'cf8a8e8f68b4e267920dba0a5f3037180cc1afd9',
    'e350545d18735c5dd2dec50dcb971f3eb4cdda24b95a79bdb6b553f6a01ceb87',
  ]);
  assert.deepEqual(hashesOf('\u{1f95a}\u{1f373}'), [
    '6be7bc9510159a196758c4aedccd2d74',
    '3d4ef89bb6feb38b43897eb356fdc5b1c0464e76',
    'c2a27bba9251e670130a13138255adf9edbc4b27327240f8ad6264998297f574',
  ]);
  assert.deepEqual(hashesOf('héllo wörld'), [
    'ed0c22cc110ede12327851863c078138',
    '24e9f5c07847ff8a2a9fa77456655792f5bc7f9f',
    'a1003f7d04a4115711d0b48a2eaf1359ce565d2d2a6fd65098dfcffadeeef59f',
  ]);
  assert.deepEqual(hashesOf('a\u0000b'), [
    '70350f6027bce3713f6b76473084309b',
    '4a3dec2d1f8245280855c42db0ee4239f917fdb8',
    '59b271ae1bbcb1d31d41929817f4b16fb439eb4f31520b5ad1d5ce98920a7138',
  ]);
  assert.deepEqual(hashesOf('\ufffd'), [
    '9b759040321a408a5c7768b4511287a6',
    '9bdb77276c1852e1fb067820472812fcf6084024',
    '83d544ccc223c057d2bf80d3f2a32982c32c3c0db8e2674820da5064783fb097',
  ]);
});

test('the output argument form binds the digest', () => {
  const rows = JSON.parse(rego({ query: 'crypto.md5("lorem ipsum", y)' }));
  assert.equal(rows[0].bindings.y, '80a751fde577028640c419000e33eba6');
});

test('a non-string literal is a compile-time type error', () => {
  assert.throws(
    () => rego({ query: 'crypto.md5(123)' }),
    (err) => err.code === 'rego_type_error' && err.message === 'crypto.md5: invalid argument(s)',
  );
});

test('a non-string from input is undefined, and an eval type error when strict', () => {
  assert.equal(rego({ query: 'crypto.md5(input.x)', input: '{"x":123}' }), '[]');
  assert.throws(
    () => rego({ query: 'crypto.md5(input.x)', input: '{"x":123}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'crypto.md5: operand 1 must be string but got number',
  );
  assert.throws(
    () => rego({ query: 'crypto.sha256(input.x)', input: '{"x":null}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'crypto.sha256: operand 1 must be string but got null',
  );
});

test('digest(algorithm, bytes) answers the raw bytes for L087-hmac', () => {
  const abc = new Uint8Array([97, 98, 99]);
  assert.equal(digest('md5', abc).length, 16);
  assert.equal(digest('sha1', abc).length, 20);
  assert.equal(digest('sha256', abc).length, 32);
  assert.deepEqual([...digest('md5', new Uint8Array(0))], [
    0xd4, 0x1d, 0x8c, 0xd9, 0x8f, 0x00, 0xb2, 0x04, 0xe9, 0x80, 0x09, 0x98, 0xec, 0xf8, 0x42, 0x7e,
  ]);
});
