// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256.
// Expected digests are the published test vectors of RFC 1321 and FIPS 180-4 and the same algorithms'
// answers on the padding-boundary lengths, as OPA v1.23.0 answers them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digest } from '../src/builtins/hashes.js';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, ...options });
const value = (query, options) => JSON.parse(run(query, options))[0].bindings.x;
const hash = (algorithm, input) => value(`x := crypto.${algorithm}(input)`, { input: JSON.stringify(input) });

// [input, md5, sha1, sha256]
const VECTORS = [
  ['', 'd41d8cd98f00b204e9800998ecf8427e', 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', '900150983cd24fb0d6963f7d28e17f72', 'a9993e364706816aba3e25717850c26c9cd0d89d',
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['lorem ipsum', '80a751fde577028640c419000e33eba6', 'bfb7759a67daeb65410490b4d98bb9da7d1ea2ce',
    '5e2bf57d3f40c4b6df69daf1936cb766f832374b4fc0259a7cbff06e2f70f269'],
  // The padding boundaries: 55 is the longest one-block message, 56 spills into a second block,
  // 64 is exactly one block of message, 119/120 the same edge two blocks up, 128 two whole blocks.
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
  // The operand's UTF-8 bytes are hashed, astral characters included.
  ['héllo😀', '9c837c88949d76509749939beea9e092', 'ef6cfe103c404ff5590b1bb2f203bf7c01bc20c5',
    'd6b405f9ec25283f0b0ae5f50a108c197765f932c448b612262215b266b795f4'],
  ['a'.repeat(100000), '1af6d6f2f682f76f80e606aeaaee1680', 'c4d4b30851182fc4eb8675494d42fd7f17e29c93',
    '6d1cf22d7cc09b085dfc25ee1a1f3ae0265804c607bc2074ad253bcc82fd81ee'],
];

test('the three digests of the test vectors, as lowercase hex', () => {
  for (const [input, md5, sha1, sha256] of VECTORS) {
    assert.equal(hash('md5', input), md5);
    assert.equal(hash('sha1', input), sha1);
    assert.equal(hash('sha256', input), sha256);
  }
});

test('a lone surrogate escape is read as U+FFFD and hashed as its UTF-8 bytes', () => {
  assert.equal(value('x := crypto.md5(input)', { input: '"\\ud800"' }), '9b759040321a408a5c7768b4511287a6');
  assert.equal(value('x := crypto.sha256("\\ud800")'),
    '83d544ccc223c057d2bf80d3f2a32982c32c3c0db8e2674820da5064783fb097');
});

test('the output-argument form binds and matches', () => {
  assert.equal(value('crypto.md5("abc", x)'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(run('crypto.md5("abc", "900150983cd24fb0d6963f7d28e17f72"); x := 1').includes('"x":1'), true);
  assert.equal(run('crypto.md5("abc", "00"); x := 1'), '[]');
});

test('digest(algorithm, bytes) is the raw digest, for L087-hmac', () => {
  const bytes = Uint8Array.from([0, 1, 2, 255, 254]);
  const hex = (algorithm) => [...digest(algorithm, bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
  assert.equal(hex('md5'), '38ec78bbc1a4d63eda25f474b99a54ef');
  assert.equal(hex('sha1'), '1b26a7676d5de2059b41f7a09451533f158744da');
  assert.equal(hex('sha256'), 'aa5cd9acfab25f643fb1cedb67f8770417ac9ce0b02cfe72a62fa1ec20e9f60a');
  assert.throws(() => digest('sha512', bytes), (err) => err.name === 'InternalError');
});

test('a non-string operand is a builtin error, undefined without strict', () => {
  for (const algorithm of ['md5', 'sha1', 'sha256']) {
    assert.equal(run(`x := crypto.${algorithm}(input.missing)`, { input: '{}' }), '[]');
    assert.equal(run(`x := crypto.${algorithm}(input.missing)`, { input: '{}', strict: true }), '[]');
    for (const [operand, type] of [[1, 'number'], [true, 'boolean'], [null, 'null'], [[1], 'array'], [{}, 'object']]) {
      const input = JSON.stringify({ v: operand });
      assert.equal(run(`x := crypto.${algorithm}(input.v)`, { input }), '[]');
      assert.throws(() => run(`x := crypto.${algorithm}(input.v)`, { input, strict: true }), (err) => {
        assert.deepEqual([err.name, err.code, err.message],
          ['RegoError', 'eval_type_error', `crypto.${algorithm}: operand 1 must be string but got ${type}`]);
        return true;
      });
    }
    // A literal of the wrong type is the type checker's error, strict or not.
    assert.throws(() => run(`x := crypto.${algorithm}(1)`), (err) => {
      assert.deepEqual([err.name, err.code, err.message],
        ['RegoError', 'rego_type_error', `crypto.${algorithm}: invalid argument(s)`]);
      return true;
    });
  }
});
