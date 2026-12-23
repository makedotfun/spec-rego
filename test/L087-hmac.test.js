// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512, crypto.hmac.equal. Expected outcomes are OPA v1.23.0's
// (the RFC 2202 / 4231 vectors among them).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr, strict = true) => {
  const rows = JSON.parse(rego({ query: `x := ${expr}`, strict }));
  return rows.length === 0 ? undefined : rows[0].bindings.x;
};

const withInput = (expr, input) => {
  const rows = JSON.parse(rego({ query: `x := ${expr}`, input: JSON.stringify(input), strict: true }));
  return rows.length === 0 ? undefined : rows[0].bindings.x;
};

test('each hmac hashes the message under the key, in lowercase hex', () => {
  assert.equal(value('crypto.hmac.md5("foo", "bar")'), '31b6db9e5eb4addb42f1a6ca07367adc');
  assert.equal(value('crypto.hmac.sha1("foo", "bar")'), '85d155c55ed286a300bd1cf124de08d87e914f3a');
  assert.equal(
    value('crypto.hmac.sha256("foo", "bar")'),
    '147933218aaabc0b8b10a2b3a5c34684c8d94341bcf10a4736dc7270f7741851',
  );
  assert.equal(
    value('crypto.hmac.sha512("foo", "bar")'),
    '24257d7210582a65c731ec55159c8184cc24c02489453e58587f71f44c23a2d61b4b72154a89d17b2d49448a8452ea066f4fc56a2bcead45c088572ffccdb3d8',
  );
  assert.equal(value('crypto.hmac.md5("", "")'), '74e6f7298a9c2d168935f58c001bad88');
  assert.equal(
    value('crypto.hmac.sha256("", "")'),
    'b613679a0814d9ec772f95d778c35fc5ff1697c493715653c6c712144292c5ad',
  );
});

test('message and key are their UTF-8 bytes', () => {
  assert.equal(value('crypto.hmac.md5("åäöçß🥲♙Ω", "秘密の")'), '20a8743c2157ac60b7e8b79c83651b8d');
  assert.equal(
    value('crypto.hmac.sha256("åäöçß🥲♙Ω", "秘密の")'),
    'eb90daeb76d4b2571fbdaf94bbb240809faa8fed93ec0c260dd38c3fdf8d963a',
  );
});

test('a key longer than the block size is hashed first', () => {
  const key80 = '\\u00aa'.repeat(80);
  const key131 = '\\u00aa'.repeat(131);
  assert.equal(
    value(`crypto.hmac.sha256("Test Using Larger Than Block-Size Key - Hash Key First", "${key80}")`),
    '156245c56b13d8f5a420f80c042b62785d23c5480efaa4a0a74fdb729e8e4a8e',
  );
  assert.equal(
    value(
      `crypto.hmac.sha512("Test Using Larger Than Block-Size Key and Larger Than One Block-Size Data", "${key131}")`,
    ),
    'abd9f6df6a365ecbc69db0abeeccb14563f336b7cd52d36868a26f72099a91bb9c1c3eb4efee63696532a615ed452237da0b64cd0c00d1bc1cc9b4365ddb43b9',
  );
});

test('crypto.hmac.equal compares the two strings, length included', () => {
  assert.equal(value('crypto.hmac.equal("31b6db9e", "31b6db9e")'), true);
  assert.equal(value('crypto.hmac.equal("31b6db9e", "31b6db9f")'), false);
  assert.equal(value('crypto.hmac.equal("31b6db9e", "31b6db9")'), false);
  assert.equal(value('crypto.hmac.equal("", "")'), true);
  assert.equal(value('crypto.hmac.equal("", "a")'), false);
});

test('a non-string operand is an operand type error, strict or undefined', () => {
  assert.throws(
    () => withInput('crypto.hmac.sha256(input.m, input.k)', { m: 1, k: 'bar' }),
    /crypto\.hmac\.sha256: operand 1 must be string but got number/,
  );
  assert.throws(
    () => withInput('crypto.hmac.sha256(input.m, input.k)', { m: 'foo', k: null }),
    /crypto\.hmac\.sha256: operand 2 must be string but got null/,
  );
  assert.throws(
    () => withInput('crypto.hmac.equal(input.a, input.b)', { a: 'x', b: [1] }),
    /crypto\.hmac\.equal: operand 2 must be string but got array/,
  );
  const rows = JSON.parse(rego({ query: 'x := crypto.hmac.md5(input.m, "bar")', input: '{"m":1}', strict: false }));
  assert.equal(rows.length, 0);
});
