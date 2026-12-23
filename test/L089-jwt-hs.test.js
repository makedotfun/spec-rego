// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384, .verify_hs512. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => {
  const rows = JSON.parse(rego({ query: `x := ${expr}`, strict: true }));
  return rows.length === 0 ? undefined : rows[0].bindings.x;
};

const thrown = (expr) => {
  try {
    value(expr);
  } catch (err) {
    return `${err.code}: ${err.message}`;
  }
  return null;
};

const signed = (bits, message, secret) =>
  `${message}.${createHmac(`sha${bits}`, secret).update(message).digest('base64url')}`;

test('each verify_hs accepts its own signature and refuses another', () => {
  for (const bits of [256, 384, 512]) {
    const token = signed(bits, 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyIjoiYWxpY2UifQ', 'secret');
    assert.equal(value(`io.jwt.verify_hs${bits}(${JSON.stringify(token)}, "secret")`), true);
    assert.equal(value(`io.jwt.verify_hs${bits}(${JSON.stringify(token)}, "wrong")`), false);
    const other = bits === 256 ? 384 : 256;
    assert.equal(value(`io.jwt.verify_hs${other}(${JSON.stringify(token)}, "secret")`), false);
  }
});

test('the header and payload are not read: any signed text verifies', () => {
  const token = signed(256, '!!!.@@@', 'sécret');
  assert.equal(value(`io.jwt.verify_hs256(${JSON.stringify(token)}, "sécret")`), true);
  const empty = signed(256, '.', '');
  assert.equal(value(`io.jwt.verify_hs256(${JSON.stringify(empty)}, "")`), true);
});

test('a padded signature section decodes as base64url.decode pads it', () => {
  const message = 'a.b';
  const sig = createHmac('sha256', 'secret').update(message).digest('base64');
  const token = `${message}.${sig.replaceAll('+', '-').replaceAll('/', '_')}`;
  assert.equal(value(`io.jwt.verify_hs256(${JSON.stringify(token)}, "secret")`), true);
});

test('a signature of the wrong length is false, not an error', () => {
  assert.equal(value('io.jwt.verify_hs256("a.b.", "secret")'), false);
  assert.equal(value('io.jwt.verify_hs256("a.b.AA", "secret")'), false);
});

test('section count and signature encoding faults are builtin errors in OPA words', () => {
  assert.equal(
    thrown('io.jwt.verify_hs256("abc", "secret")'),
    'eval_builtin_error: io.jwt.verify_hs256: encoded JWT had no period separators',
  );
  assert.equal(
    thrown('io.jwt.verify_hs384("a.b", "secret")'),
    'eval_builtin_error: io.jwt.verify_hs384: encoded JWT must have 3 sections, found 2',
  );
  assert.equal(
    thrown('io.jwt.verify_hs512("a.b.c.d", "secret")'),
    'eval_builtin_error: io.jwt.verify_hs512: encoded JWT must have 3 sections, found 4',
  );
  assert.equal(
    thrown('io.jwt.verify_hs256("a.b.!!!", "secret")'),
    'eval_builtin_error: io.jwt.verify_hs256: JWT signature had invalid encoding: ' +
      'illegal base64 data at input byte 0',
  );
  assert.equal(
    thrown('io.jwt.verify_hs256("a.b.A", "secret")'),
    'eval_builtin_error: io.jwt.verify_hs256: JWT signature had invalid encoding: illegal base64url string: A',
  );
});
