// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 (DESIGN.md "Leaves"). The expected digests are the
// standard ones (RFC 1321 / FIPS 180 test vectors and the system md5sum/sha1sum/sha256sum for the rest),
// written out; the lengths 55/56 and 119/120 straddle the padding boundary where the length word spills
// into a second block, and 64/128 are whole blocks.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { digest, utf8Bytes } from '../src/builtins/hashes.js';

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const bindings = (query, input, strict) =>
  JSON.parse(rego({ query, input: JSON.stringify(input), strict })).map((row) => row.bindings ?? {});

// [input, md5, sha1, sha256]
const VECTORS = [
  ['', 'd41d8cd98f00b204e9800998ecf8427e', 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', '900150983cd24fb0d6963f7d28e17f72', 'a9993e364706816aba3e25717850c26c9cd0d89d',
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['lorem ipsum', '80a751fde577028640c419000e33eba6', 'bfb7759a67daeb65410490b4d98bb9da7d1ea2ce',
    '5e2bf57d3f40c4b6df69daf1936cb766f832374b4fc0259a7cbff06e2f70f269'],
  ['中文', 'a7bac2239fcdcb3a067903d8077c4a07', '7be2d2d20c106eee0836c9bc2b939890a78e8fb3',
    '72726d8818f693066ceb69afa364218b692e62ea92b385782363780f47529c21'],
  ['héllo 😀 𝄞', '0261bdf5a77e68323b2cd08c89ef55d0', 'be4518867fe35e43558403087d26d2548c468a7f',
    'e4246544f4a349502c663e626b70ecb1ca189cb0e68c96651101176484828396'],
  ['a'.repeat(55), 'ef1772b6dff9a122358552954ad0df65', 'c1c8bbdc22796e28c0e15163d20899b65621d65a',
    '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
  ['a'.repeat(56), '3b0c8ac703f828b04c6c197006d17218', 'c2db330f6083854c99d4b5bfb6e8f29f201be699',
    'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a'],
  ['a'.repeat(64), '014842d480b571495a4a0363793f7367', '0098ba824b5c16427bd7a1122a5a442a25ec644d',
    'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'],
  ['a'.repeat(119), '8a7bd0732ed6a28ce75f6dabc90e1613', 'ee971065aaa017e0632a8ca6c77bb3bf8b1dfc56',
    '31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb'],
  ['a'.repeat(120), '5f61c0ccad4cac44c75ff505e1f1e537', 'f34c1488385346a55709ba056ddd08280dd4c6d6',
    '2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c'],
  ['a'.repeat(128), 'e510683b3f5ffe4093d021808bc6ff70', 'ad5b3fdbcb526778c2839d2f151ea753995e26a0',
    '6836cf13bac400e9105071cd6af47084dfacad4e5e302c94bfed24e013afb73e'],
  ['a'.repeat(1000), 'cabe45dcc9ae5b66ba86600cca6b8ba8', '291e9a6c66994949b57ba5e650361e98fc36b1ba',
    '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3'],
];

test('known vectors, through rego()', () => {
  for (const [input, md5, sha1, sha256] of VECTORS) {
    assert.deepEqual(bindings('x := crypto.md5(input)', input), [{ x: md5 }]);
    assert.deepEqual(bindings('x := crypto.sha1(input)', input), [{ x: sha1 }]);
    assert.deepEqual(bindings('x := crypto.sha256(input)', input), [{ x: sha256 }]);
  }
});

test('a million bytes, through digest()', () => {
  const bytes = utf8Bytes('a'.repeat(1000000));
  assert.equal(hex(digest('md5', bytes)), '7707d6ae4e027c70eea2a935c2296f21');
  assert.equal(hex(digest('sha1', bytes)), '34aa973cd4c4daa4f61eeb2bdbad27316534016f');
  assert.equal(hex(digest('sha256', bytes)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
});

test('digest() answers a Uint8Array of the algorithm’s length, and refuses another algorithm', () => {
  for (const [algorithm, length] of [['md5', 16], ['sha1', 20], ['sha256', 32]]) {
    const out = digest(algorithm, new Uint8Array([0, 255, 128]));
    assert.ok(out instanceof Uint8Array);
    assert.equal(out.length, length);
  }
  assert.throws(() => digest('sha512', new Uint8Array()), /unknown algorithm sha512/);
});

test('utf8Bytes is UTF-8, a lone surrogate reading as U+FFFD', () => {
  assert.equal(hex(utf8Bytes('')), '');
  assert.equal(hex(utf8Bytes('abc')), '616263');
  assert.equal(hex(utf8Bytes('中文')), 'e4b8ade69687');
  assert.equal(hex(utf8Bytes('é')), 'c3a9');
  assert.equal(hex(utf8Bytes('😀')), 'f09f9880');
  assert.equal(hex(utf8Bytes('\ud800')), 'efbfbd');
  assert.equal(hex(utf8Bytes('a\udc00b')), '61efbfbd62');
  assert.equal(hex(utf8Bytes('\ud83d\ude00')), 'f09f9880');
});

test('the operand is hashed as its UTF-8 bytes, escapes and all', () => {
  assert.deepEqual(bindings('x := crypto.md5("\\u0000")', null), [{ x: '93b885adfe0da089cdf634904fd59f71' }]);
  // A lone surrogate escape reads as U+FFFD on the way in (DESIGN.md "Values"), so the two agree.
  assert.deepEqual(bindings('x := crypto.md5("\\ud800"); y := crypto.md5("\\ufffd")', null),
    [{ x: '9b759040321a408a5c7768b4511287a6', y: '9b759040321a408a5c7768b4511287a6' }]);
  assert.deepEqual(bindings('crypto.sha1("abc", x)', null),
    [{ x: 'a9993e364706816aba3e25717850c26c9cd0d89d' }]);
});

test('a non-string operand is eval_type_error, strict or undefined', () => {
  for (const [name, input, got] of [
    ['crypto.md5', 123, 'number'],
    ['crypto.sha1', true, 'boolean'],
    ['crypto.sha256', null, 'null'],
    ['crypto.md5', [1], 'array'],
    ['crypto.sha1', { a: 1 }, 'object'],
  ]) {
    assert.deepEqual(bindings(`x := ${name}(input)`, input), []);
    assert.throws(() => bindings(`x := ${name}(input)`, input, true), (err) => {
      assert.deepEqual([err.name, err.code, err.message],
        ['RegoError', 'eval_type_error', `${name}: operand 1 must be string but got ${got}`]);
      return true;
    });
  }
});
