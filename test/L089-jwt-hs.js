// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384, .verify_hs512. Expected outcomes are OPA v1.23.0's: true
// exactly when the signature section is the HMAC of "header.payload" under the secret, the header never read.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const value = (expr, opts) => rows(`x := ${expr}`, opts)[0]?.bindings?.x;
const viaInput = (expr, x, strict = true) => rego({
  query: `x := ${expr}`,
  input: JSON.stringify({ x }),
  strict,
});

const HS256 = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
  + '.eyJ1c2VyIjoiYWxpY2UiLCJhenAiOiJhbGljZSIsInN1Ym9yZGluYXRlcyI6W10sImhyIjpmYWxzZX0'
  + '.rz3jTY033z-NrKfwrK89_dcLF7TN4gwCMj-fVBDyLoM';
const HS384 = 'eyJhbGciOiJIUzM4NCJ9.eyJTY29wZXMiOlsiZm9vIiwiYmFyIl0sIm5iZiI6MTQ1MTYwNjQwMH0'
  + '.g98lHYzuqINVppLMoEZT7jlpX0IBSo9zKGoN9DhQg7Ua3YjLXbJMjzESjIHXOGLB';
const HS512 = 'eyJhbGciOiJIUzUxMiJ9.eyJTY29wZXMiOlsiZm9vIiwiYmFyIl0sIm5iZiI6MTQ1MTYwNjQwMH0'
  + '.F6-xviRhK2OLcJJHFivhQqMN_dgX5boDrwbVKkdo9flQQNk-AaKpH3uYycFvBEd_erVefcsri_PkL4fjLSZ7ZA';

test('a correctly signed token verifies, under its own algorithm only', () => {
  assert.equal(value(`io.jwt.verify_hs256("${HS256}", "secret")`), true);
  assert.equal(value(`io.jwt.verify_hs384("${HS384}", "secret")`), true);
  assert.equal(value(`io.jwt.verify_hs512("${HS512}", "secret")`), true);
  assert.equal(value(`io.jwt.verify_hs384("${HS256}", "secret")`), false);
  assert.equal(value(`io.jwt.verify_hs256("${HS384}", "secret")`), false);
  assert.equal(value(`io.jwt.verify_hs512("${HS384}", "secret")`), false);
  // The output-argument form binds the same answer.
  assert.deepEqual(rows(`io.jwt.verify_hs256("${HS256}", "secret", x)`)[0].bindings, { x: true });
});

test('a wrong secret, tampered section, or wrong-length signature is false', () => {
  assert.equal(value(`io.jwt.verify_hs256("${HS256}", "Secret")`), false);
  assert.equal(value(`io.jwt.verify_hs256("${HS256}", "")`), false);
  const [head, payload, signature] = HS256.split('.');
  assert.equal(value(`io.jwt.verify_hs256("${head}.e30.${signature}", "secret")`), false);
  assert.equal(value(`io.jwt.verify_hs256("${head}.${payload}.", "secret")`), false);
  assert.equal(value(`io.jwt.verify_hs256("${head}.${payload}.AAAA", "secret")`), false);
  assert.equal(value('io.jwt.verify_hs256("..", "secret")'), false);
  assert.equal(value('io.jwt.verify_hs256("a.b.cc", "secret")'), false);
});

test('the header is never read: alg claims and non-JSON sections do not matter', () => {
  // Signed HS256 under "secret" although the header claims alg none.
  assert.equal(
    value('io.jwt.verify_hs256("eyJhbGciOiJub25lIn0.e30.K5fUbCOH9sO36oYAO2K4X-L0PdIX_krQaQtpuNIHgXo", "secret")'),
    true,
  );
  // Neither section is JSON; the signature still decides.
  assert.equal(
    value('io.jwt.verify_hs256("bm90IGpzb24.YWxzbyBub3Q.oqPKmYhtn1pflGrKSmyQTYZuw_PrRVojOfzn82_tdI0", "secret")'),
    true,
  );
});

test('empty, unicode, and over-block-length secrets sign as their UTF-8 bytes', () => {
  assert.equal(
    value('io.jwt.verify_hs256("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.1LG93aVmWxTjIYbOpq82090Usv2JN5h-dgYvMjQgP7w", "")'),
    true,
  );
  assert.equal(
    value('io.jwt.verify_hs256("eyJhbGciOiJIUzI1NiJ9.e30.2N0JjCFcBdOmmyDvy4JnhUyE64xs-3HiZsuVEKwU3Aw", "sécret🔑")'),
    true,
  );
  const longKey = 'k'.repeat(200);
  assert.equal(
    value(`io.jwt.verify_hs512("eyJhbGciOiJIUzUxMiJ9.e30.518QUhvfNUYx6OJ-03kflAhoLwXIs2gzFJsykcIaUt7NjRTWs3iupmKITPJpBijNJ2RFzxKpLudjy39XfPlQXQ", "${longKey}")`),
    true,
  );
});

test('a token that is not three sections is the builtin error', () => {
  for (const [token, found] of [['', 1], ['abc', 1], ['a.b', 2], ['a.b.c.d', 4], ['.', 2]]) {
    assert.throws(
      () => rego({ query: `x := io.jwt.verify_hs256("${token}", "secret")`, strict: true }),
      (err) => err.code === 'eval_builtin_error'
        && err.message === `io.jwt.verify_hs256: encoded JWT must have 3 sections, found ${found}`,
      token,
    );
    assert.equal(rego({ query: `x := io.jwt.verify_hs256("${token}", "secret")` }), '[]', token);
  }
  assert.throws(
    () => rego({ query: 'x := io.jwt.verify_hs512("a.b", "secret")', strict: true }),
    (err) => err.message === 'io.jwt.verify_hs512: encoded JWT must have 3 sections, found 2',
  );
});

test('a signature that is not raw base64url is the illegal-base64 error', () => {
  const [head, payload] = HS256.split('.');
  for (const [signature, at] of [
    ['AB=C', 2], // padding is not raw base64url
    ['AB*C', 2],
    ['AB C', 2],
    ['A', 0], // a lone final character
    ['ABCDE', 4],
    ['éé', 0], // counted in UTF-8 bytes
    ['ABé', 2],
  ]) {
    assert.throws(
      () => rego({ query: `x := io.jwt.verify_hs256("${head}.${payload}.${signature}", "secret")`, strict: true }),
      (err) => err.code === 'eval_builtin_error'
        && err.message === `io.jwt.verify_hs256: illegal base64 data at input byte ${at}`,
      signature,
    );
  }
  // CR and LF inside the signature are ignored, as Go's decoder ignores them.
  const signature = HS256.split('.')[2];
  const wrapped = `${signature.slice(0, 10)}\\r\\n${signature.slice(10)}`;
  assert.equal(value(`io.jwt.verify_hs256("${head}.${payload}.${wrapped}", "secret")`), true);
});

test('a non-string operand is the operand type error', () => {
  assert.throws(
    () => viaInput('io.jwt.verify_hs256(input.x, "secret")', 42),
    (err) => err.code === 'eval_type_error'
      && err.message === 'io.jwt.verify_hs256: operand 1 must be string but got number',
  );
  assert.throws(
    () => viaInput(`io.jwt.verify_hs256("${HS256}", input.x)`, null),
    (err) => err.message === 'io.jwt.verify_hs256: operand 2 must be string but got null',
  );
  assert.equal(viaInput('io.jwt.verify_hs256(input.x, "secret")', 42, false), '[]');
});
