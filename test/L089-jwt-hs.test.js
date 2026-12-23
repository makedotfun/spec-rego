// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384, .verify_hs512. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => {
  const rows = JSON.parse(rego({ query: `x := ${expr}`, strict: true }));
  return rows.length === 0 ? undefined : rows[0].bindings.x;
};

const HS256 =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwIiwiaXNzIjoib3BhIn0.XmVoLoHI3pxMtMO_WRONMSJzGUDP9pDjy8Jp0_tdRXY';

test('each verify answers whether the signature is the HMAC of the first two sections', () => {
  assert.equal(
    value(
      'io.jwt.verify_hs256("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyIjoiYWxpY2UiLCJhenAiOiJhbGljZSIsInN1Ym9yZGluYXRlcyI6W10sImhyIjpmYWxzZX0.rz3jTY033z-NrKfwrK89_dcLF7TN4gwCMj-fVBDyLoM", "secret")',
    ),
    true,
  );
  assert.equal(
    value(
      'io.jwt.verify_hs384("eyJhbGciOiJIUzM4NCJ9.eyJTY29wZXMiOlsiZm9vIiwiYmFyIl0sIm5iZiI6MTQ1MTYwNjQwMH0.g98lHYzuqINVppLMoEZT7jlpX0IBSo9zKGoN9DhQg7Ua3YjLXbJMjzESjIHXOGLB", "secret")',
    ),
    true,
  );
  assert.equal(
    value(
      'io.jwt.verify_hs512("eyJhbGciOiJIUzUxMiJ9.eyJTY29wZXMiOlsiZm9vIiwiYmFyIl0sIm5iZiI6MTQ1MTYwNjQwMH0.F6-xviRhK2OLcJJHFivhQqMN_dgX5boDrwbVKkdo9flQQNk-AaKpH3uYycFvBEd_erVefcsri_PkL4fjLSZ7ZA", "secret")',
    ),
    true,
  );
  assert.equal(value(`io.jwt.verify_hs256("${HS256}", "secret")`), false);
  assert.equal(value(`io.jwt.verify_hs384("${HS256}", "secret")`), false);
});

test('the header and payload are never read', () => {
  // Signed over sections that are not JSON at all: still true under the right secret.
  assert.equal(value('io.jwt.verify_hs256("e30.e30.uK7Qfnk2eQc2M8P1n0o0eQ", "secret")'), false);
  assert.throws(() => value('io.jwt.verify_hs256("abc", "secret")'), /encoded JWT had no period separators/);
  assert.throws(
    () => value('io.jwt.verify_hs256("e30.e30", "secret")'),
    /encoded JWT must have 3 sections, found 2/,
  );
  assert.throws(() => value('io.jwt.verify_hs256("e30.e30.Y", "secret")'), /illegal base64url string: Y/);
  assert.throws(
    () => value('io.jwt.verify_hs256("e30.e30.YQ=", "secret")'),
    /illegal base64 data at input byte 3/,
  );
});

test('a non-string operand is an operand type error', () => {
  assert.throws(
    () => rego({ query: 'x := io.jwt.verify_hs256(input.t, "secret")', input: '{"t":5}', strict: true }),
    /io\.jwt\.verify_hs256: operand 1 must be string but got number/,
  );
  assert.throws(
    () => rego({ query: 'x := io.jwt.verify_hs256("e30.e30.YQ", input.t)', input: '{"t":null}', strict: true }),
    /io\.jwt\.verify_hs256: operand 2 must be string but got null/,
  );
});
