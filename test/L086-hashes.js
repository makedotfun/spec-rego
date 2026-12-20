import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';
import { digest } from '../src/builtins/hashes.js';

const algorithms = ['md5', 'sha1', 'sha256'];
const hex = (arr) => Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
const apply = (text) => algorithms.map(alg => builtinOf('crypto.' + alg).fn([text]));

test('empty and abc give standard digests with lowercase, fixed-width hex', () => {
  assert.deepEqual(apply(''), [
    'd41d8cd98f00b204e9800998ecf8427e',
    'da39a3ee5e6b4b0d3255bfef95601890afd80709',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  ]);
  assert.deepEqual(apply('abc'), [
    '900150983cd24fb0d6963f7d28e17f72',
    'a9993e364706816aba3e25717850c26c9cd0d89d',
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  ]);
});

test('a second block becomes necessary at 56 bytes, even before the first is full', () => {
  assert.deepEqual(apply('a'.repeat(55)), [
    'ef1772b6dff9a122358552954ad0df65',
    'c1c8bbdc22796e28c0e15163d20899b65621d65a',
    '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318',
  ]);
  assert.deepEqual(apply('a'.repeat(56)), [
    '3b0c8ac703f828b04c6c197006d17218',
    'c2db330f6083854c99d4b5bfb6e8f29f201be699',
    'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a',
  ]);
});

test('digest respects byte offsets, owns its result and leaves the input intact', () => {
  const storage = Uint8Array.from({ length: 263 }, (_, i) => i - 3);
  const saved = storage.slice();
  const view = storage.subarray(3, 259);
  const values = algorithms.map(alg => digest(alg, view));
  assert.ok(values.every(v => v instanceof Uint8Array));
  assert.deepEqual(values.map(hex), [
    'e2c865db4162bed963bfaa9ef6ac18f0',
    '4916d6bdb7f78e6803698cab32d1586ea457dfc8',
    '40aff2e9d2d8922e47afd4648e6967497158785fbd1da870e7110266bf944880',
  ]);
  const again = digest('sha1', view);
  values[1].fill(0);
  assert.equal(hex(again), '4916d6bdb7f78e6803698cab32d1586ea457dfc8');
  assert.deepEqual(storage, saved);
});

test('UTF-8 boundaries and embedded zero bytes are preserved', () => {
  const text = '\0\x7f\u0080\u07ff\u0800\uffff\u{10000}\u{10ffff}';
  const bytes = Uint8Array.of(0, 127, 194, 128, 223, 191, 224, 160, 128, 239, 191, 191,
    240, 144, 128, 128, 244, 143, 191, 191);
  assert.deepEqual(apply(text), algorithms.map(alg => hex(digest(alg, bytes))));
  assert.notDeepEqual(apply('e\u0301'), apply('é'));
});

test('strict and non-strict calls use the evaluator error path', () => {
  for (const alg of algorithms) {
    const query = 'out = crypto.' + alg + '(input)';
    const input = '{}';
    assert.equal(rego({ query, input }), '[]');
    assert.throws(() => rego({ query, input, strict: true }), {
      code: 'eval_type_error', message: 'crypto.' + alg + ': operand 1 must be string but got object',
    });
  }
});

test('a million bytes exercise repeated block compression', () => {
  assert.deepEqual(apply('a'.repeat(1000000)), [
    '7707d6ae4e027c70eea2a935c2296f21',
    '34aa973cd4c4daa4f61eeb2bdbad27316534016f',
    'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
  ]);
});
