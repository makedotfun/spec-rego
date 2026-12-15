// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 (DESIGN.md "Leaves"). Expected digests are the
// published RFC 1321 / FIPS 180-4 test vectors and the standard values for the boundary lengths, as
// OPA v1.23.0 answers them (the UTF-8 bytes of the string, lowercase hex).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digest } from '../src/builtins/hashes.js';
import { rego } from '../src/index.js';

const bound = (query, extra = {}) => JSON.parse(rego({ query, ...extra })).map((row) => row.bindings?.x);
const hexOf = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const encode = (text) => new TextEncoder().encode(text);

// [input, md5, sha1, sha256]
const VECTORS = [
  ['', 'd41d8cd98f00b204e9800998ecf8427e', 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', '900150983cd24fb0d6963f7d28e17f72', 'a9993e364706816aba3e25717850c26c9cd0d89d',
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['lorem ipsum', '80a751fde577028640c419000e33eba6', 'bfb7759a67daeb65410490b4d98bb9da7d1ea2ce',
    '5e2bf57d3f40c4b6df69daf1936cb766f832374b4fc0259a7cbff06e2f70f269'],
  ['The quick brown fox jumps over the lazy dog', '9e107d9d372bb6826bd81d3542a419d6',
    '2fd4e1c67a2d28fced849ee1bb76e7391b93eb12',
    'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592'],
  // The 56-byte FIPS example: the padding no longer fits the first block.
  ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '8215ef0796a20bcaaae116d3876c664a',
    '84983e441c3bd26ebaae4aa1f95129e5e54670f1',
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
  // Unicode: two-, three- and four-byte UTF-8, a surrogate pair in the source.
  ['héllo 🌍', 'a4115cc10566f0181d01df50100b37ff', '3d100d877e936e4baff8c55a424233d2383c315f',
    'cbbcee01a3fc5f1c0db23e02be25316adf28ede876031fdbabe5f4fabe47ed7f'],
  ['𝄞', '2f55b29a01926aefd853073664ac7afb', 'e4a5ca681e4b2fa112844dca54e7b868086aee0b',
    'e419efd3d6046adf7662b0daadab65047e8014a523316d7ccc8710de694aa9b6'],
  ['�', '9b759040321a408a5c7768b4511287a6', '9bdb77276c1852e1fb067820472812fcf6084024',
    '83d544ccc223c057d2bf80d3f2a32982c32c3c0db8e2674820da5064783fb097'],
];

// [length of 'a' repeated, md5, sha1, sha256]: either side of every padding boundary.
const BOUNDARIES = [
  [55, 'ef1772b6dff9a122358552954ad0df65', 'c1c8bbdc22796e28c0e15163d20899b65621d65a',
    '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
  [56, '3b0c8ac703f828b04c6c197006d17218', 'c2db330f6083854c99d4b5bfb6e8f29f201be699',
    'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a'],
  [57, '652b906d60af96844ebd21b674f35e93', 'f08f24908d682555111be7ff6f004e78283d989a',
    'f13b2d724659eb3bf47f2dd6af1accc87b81f09f59f2b75e5c0bed6589dfe8c6'],
  [63, 'b06521f39153d618550606be297466d5', '03f09f5b158a7a8cdad920bddc29b81c18a551f5',
    '7d3e74a05d7db15bce4ad9ec0658ea98e3f06eeecf16b4c6fff2da457ddc2f34'],
  [64, '014842d480b571495a4a0363793f7367', '0098ba824b5c16427bd7a1122a5a442a25ec644d',
    'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'],
  [65, 'c743a45e0d2e6a95cb859adae0248435', '11655326c708d70319be2610e8a57d9a5b959d3b',
    '635361c48bb9eab14198e76ea8ab7f1a41685d6ad62aa9146d301d4f17eb0ae0'],
  [119, '8a7bd0732ed6a28ce75f6dabc90e1613', 'ee971065aaa017e0632a8ca6c77bb3bf8b1dfc56',
    '31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb'],
  [120, '5f61c0ccad4cac44c75ff505e1f1e537', 'f34c1488385346a55709ba056ddd08280dd4c6d6',
    '2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c'],
  [128, 'e510683b3f5ffe4093d021808bc6ff70', 'ad5b3fdbcb526778c2839d2f151ea753995e26a0',
    '6836cf13bac400e9105071cd6af47084dfacad4e5e302c94bfed24e013afb73e'],
];

test('the three builtins over known strings, through rego()', () => {
  for (const [input, md5, sha1, sha256] of VECTORS) {
    const extra = { input: JSON.stringify(input) };
    assert.deepEqual(bound('x := crypto.md5(input)', extra), [md5], `md5 ${JSON.stringify(input)}`);
    assert.deepEqual(bound('x := crypto.sha1(input)', extra), [sha1], `sha1 ${JSON.stringify(input)}`);
    assert.deepEqual(bound('x := crypto.sha256(input)', extra), [sha256], `sha256 ${JSON.stringify(input)}`);
  }
  assert.deepEqual(bound('x := crypto.md5("lorem ipsum")'), ['80a751fde577028640c419000e33eba6']);
});

test('padding boundaries: 55/56/57, 63/64/65, 119/120 and 128 bytes', () => {
  for (const [length, md5, sha1, sha256] of BOUNDARIES) {
    const bytes = encode('a'.repeat(length));
    assert.equal(hexOf(digest('md5', bytes)), md5, `md5 ${length}`);
    assert.equal(hexOf(digest('sha1', bytes)), sha1, `sha1 ${length}`);
    assert.equal(hexOf(digest('sha256', bytes)), sha256, `sha256 ${length}`);
  }
});

test('digest() over raw bytes: every byte value, a million bytes, no mutation', () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  assert.equal(hexOf(digest('md5', all)), 'e2c865db4162bed963bfaa9ef6ac18f0');
  assert.equal(hexOf(digest('sha1', all)), '4916d6bdb7f78e6803698cab32d1586ea457dfc8');
  assert.equal(hexOf(digest('sha256', all)), '40aff2e9d2d8922e47afd4648e6967497158785fbd1da870e7110266bf944880');
  const million = encode('a'.repeat(1_000_000));
  assert.equal(hexOf(digest('md5', million)), '7707d6ae4e027c70eea2a935c2296f21');
  assert.equal(hexOf(digest('sha1', million)), '34aa973cd4c4daa4f61eeb2bdbad27316534016f');
  assert.equal(hexOf(digest('sha256', million)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  const copy = Uint8Array.from(all);
  digest('sha256', all);
  assert.deepEqual(all, copy);
  assert.equal(digest('md5', all).length, 16);
  assert.equal(digest('sha1', all).length, 20);
  assert.equal(digest('sha256', all).length, 32);
  assert.throws(() => digest('sha512', all), /unknown algorithm sha512/);
});

test('a lone surrogate escape reads as U+FFFD and hashes as its UTF-8 bytes', () => {
  assert.deepEqual(bound('x := crypto.sha256("\\ud800")'),
    ['83d544ccc223c057d2bf80d3f2a32982c32c3c0db8e2674820da5064783fb097']);
  assert.deepEqual(bound('x := crypto.md5(input)', { input: '"\\udfff"' }),
    ['9b759040321a408a5c7768b4511287a6']);
});

test('a non-string operand is an eval_type_error, strict and not', () => {
  for (const [name, input, got] of [
    ['crypto.md5', '1', 'number'],
    ['crypto.sha1', 'true', 'boolean'],
    ['crypto.sha256', 'null', 'null'],
    ['crypto.md5', '[1]', 'array'],
    ['crypto.sha1', '{"a": 1}', 'object'],
  ]) {
    const query = `x := ${name}(input)`;
    assert.throws(() => rego({ query, input, strict: true }),
      (err) => err.name === 'RegoError' && err.code === 'eval_type_error'
        && err.message === `${name}: operand 1 must be string but got ${got}`);
    assert.equal(rego({ query, input }), '[]');
  }
});
