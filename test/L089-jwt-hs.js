// L089-jwt-hs: tests. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of the query's x, or the error it stops with.
function outcome(query, input) {
  try {
    const rows = JSON.parse(rego({ query, input, strict: true }));
    return rows.map((row) => JSON.stringify(row.bindings.x)).join();
  } catch (e) {
    return `${e.code}: ${e.message}`;
  }
}

function check(cases) {
  for (const [query, expected, input] of cases) assert.equal(outcome(query, input), expected, query);
}

test('verifying', () => {
  check([
    ['x := io.jwt.verify_hs256("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyIjoiYWxpY2UiLCJhenAiOiJhbGljZSIsInN1Ym9yZGluYXRlcyI6W10sImhyIjpmYWxzZX0.rz3jTY033z-NrKfwrK89_dcLF7TN4gwCMj-fVBDyLoM", "secret")', 'true'],
    ['x := io.jwt.verify_hs256("eyJhbGciOiJIUzI1NiJ9.e30.AAEC", "secret")', 'false'],
    ['x := io.jwt.verify_hs512("eyJhbGciOiJIUzUxMiJ9.e30.AAEC", "secret")', 'false'],
  ]);
});

test('refusals', () => {
  check([
    ['x := io.jwt.verify_hs256("a.b", "s")', 'eval_builtin_error: io.jwt.verify_hs256: encoded JWT must have 3 sections, found 2'],
    ['x := io.jwt.verify_hs384("a.b.!", "s")', 'eval_builtin_error: io.jwt.verify_hs384: illegal base64url string: !'],
    ['x := io.jwt.verify_hs256("a.b.c", input)', 'eval_type_error: io.jwt.verify_hs256: operand 2 must be string but got number', '1'],
  ]);
});
