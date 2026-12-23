// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512, crypto.hmac.equal.
// Expected outcomes are OPA v1.23.0's. The message is operand 1, the key operand 2.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, input: '{}', ...options });
const value = (query, options) => JSON.parse(run(query, options))[0].bindings.x;

test('the four HMACs of a message under a key, as lowercase hex', () => {
  assert.equal(value('x := crypto.hmac.md5("foo", "bar")'), '31b6db9e5eb4addb42f1a6ca07367adc');
  assert.equal(value('x := crypto.hmac.sha1("foo", "bar")'), '85d155c55ed286a300bd1cf124de08d87e914f3a');
  assert.equal(value('x := crypto.hmac.sha256("foo", "bar")'), '147933218aaabc0b8b10a2b3a5c34684c8d94341bcf10a4736dc7270f7741851');
  assert.equal(
    value('x := crypto.hmac.sha512("foo", "bar")'),
    '24257d7210582a65c731ec55159c8184cc24c02489453e58587f71f44c23a2d61b4b72154a89d17b2d49448a8452ea066f4fc56a2bcead45c088572ffccdb3d8',
  );
  assert.equal(value('x := crypto.hmac.sha256("", "")'), 'b613679a0814d9ec772f95d778c35fc5ff1697c493715653c6c712144292c5ad');
});

test('message and key are hashed as their UTF-8 bytes, long keys hashed first', () => {
  const longKey = JSON.stringify('k'.repeat(200));
  assert.equal(value(`x := crypto.hmac.sha256("foo", ${longKey})`), '97b4335c03b66b1221684426f0363e9eb0e2720efbc1f5bee17a5b68dd91e103');
  assert.equal(
    value(`x := crypto.hmac.sha512("foo", ${longKey})`),
    '1a45f953211fe2a942d7fea925d6bd5849b6b43d24f0ceea3564e1e5375afe50f3f43c885bed04ecb1d918f305a2d847844b1adf937c8836fef78a4c61541958',
  );
  assert.notEqual(value('x := crypto.hmac.sha256("héllo", "bar")'), value('x := crypto.hmac.sha256("hello", "bar")'));
});

test('crypto.hmac.equal compares the operand bytes', () => {
  assert.equal(value('x := crypto.hmac.equal("31b6db9e", "31b6db9e")'), true);
  assert.equal(value('x := crypto.hmac.equal("31b6db9e", "31b6db")'), false);
  assert.equal(value('x := crypto.hmac.equal("", "")'), true);
});

test('a wrong-typed operand is the eval_type_error at its position', () => {
  assert.throws(
    () => run('x := crypto.hmac.sha256(input, "k")', { strict: true, input: '1' }),
    (err) => err.code === 'eval_type_error' && err.message === 'crypto.hmac.sha256: operand 1 must be string but got number',
  );
  assert.throws(
    () => run('x := crypto.hmac.equal("a", input)', { strict: true, input: 'true' }),
    (err) => err.code === 'eval_type_error' && err.message === 'crypto.hmac.equal: operand 2 must be string but got boolean',
  );
  assert.equal(run('x := crypto.hmac.md5(input, "k")', { input: '1' }), '[]');
});
