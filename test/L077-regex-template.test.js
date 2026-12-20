// L077-regex-template: regex.template_match (DESIGN.md "Leaves").
// Expected outcomes match OPA v1.23.0 (v1/topdown/regex.go, v1/topdown/regex_template.go).
// The matching cases build on L073-re2's compileRegex; the operand, delimiter and
// unbalanced-braces errors are this leaf's own and hold with or without it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rego } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES = JSON.parse(readFileSync(join(HERE, '..', 'examples', 'L077-regex-template.json'), 'utf8'));

const run = (query, opts = {}) => rego({ query, ...opts });
const evalExpr = (query, opts = {}) => JSON.parse(run(query, opts)).map((r) => r.expressions[0].value);

function assertRegoError(fn, code, expectedMessage) {
  assert.throws(fn, (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, code);
    assert.equal(err.message, expectedMessage);
    return true;
  });
}

test('all examples/L077-regex-template.json cases pass (2 OPA conformance cases)', () => {
  assert.equal(EXAMPLES.length, 2);
  for (const c of EXAMPLES) {
    const rows = JSON.parse(rego({ modules: c.modules, query: c.query, data: c.data, strict: c.strict }));
    assert.deepEqual(rows.map((r) => r.bindings), c.expect.result);
  }
});

test('template_match: placeholders, literal quoting, anchoring', () => {
  assert.deepEqual(evalExpr('regex.template_match("urn:foo:{.*}", "urn:foo:bar:baz", "{", "}")'), [true]);
  assert.deepEqual(evalExpr('regex.template_match("urn:foo:<.*>", "urn:foo:bar:baz", "<", ">")'), [true]);
  assert.deepEqual(evalExpr('regex.template_match("urn:foo:{[0-9]+}", "urn:foo:123", "{", "}")'), [true]);
  assert.deepEqual(evalExpr('regex.template_match("urn:foo:{[0-9]+}", "urn:foo:bar", "{", "}")'), [false]);
  // The literal text is quoted: '.' outside a placeholder is a dot, not any character.
  assert.deepEqual(evalExpr('regex.template_match("a.c:{.*}", "a.c:x", "{", "}")'), [true]);
  assert.deepEqual(evalExpr('regex.template_match("a.c:{.*}", "abc:x", "{", "}")'), [false]);
  // The generated pattern is anchored at both ends.
  assert.deepEqual(evalExpr('regex.template_match("foo:{.*}", "xfoo:bar", "{", "}")'), [false]);
  assert.deepEqual(evalExpr('regex.template_match("foo:{[0-9]+}", "foo:123x", "{", "}")'), [false]);
  // No placeholder at all: a plain literal match.
  assert.deepEqual(evalExpr('regex.template_match("plain", "plain", "{", "}")'), [true]);
  assert.deepEqual(evalExpr('regex.template_match("plain", "plai", "{", "}")'), [false]);
  assert.deepEqual(evalExpr('regex.template_match("", "", "{", "}")'), [true]);
  // Several placeholders, and a nested balanced pair inside one ({2,10}).
  assert.deepEqual(evalExpr('regex.template_match("{[a-z]+}:{[0-9]{2,10}}", "abc:123", "{", "}")'), [true]);
  assert.deepEqual(evalExpr('regex.template_match("{[a-z]+}:{[0-9]{2,10}}", "abc:1", "{", "}")'), [false]);
  // An empty placeholder is an empty regular expression.
  assert.deepEqual(evalExpr('regex.template_match("a{}b", "ab", "{", "}")'), [true]);
});

test('template_match: operand type errors, in order', () => {
  const strict = { strict: true, input: '{"n": 1}' };
  assertRegoError(
    () => run('regex.template_match(input.n, "x", "{", "}")', strict),
    'eval_type_error',
    'regex.template_match: operand 1 must be string but got number',
  );
  assertRegoError(
    () => run('regex.template_match("x", input.n, "{", "}")', strict),
    'eval_type_error',
    'regex.template_match: operand 2 must be string but got number',
  );
  assertRegoError(
    () => run('regex.template_match("x", "x", input.n, "}")', strict),
    'eval_type_error',
    'regex.template_match: operand 3 must be string but got number',
  );
  assertRegoError(
    () => run('regex.template_match("x", "x", "{", input.n)', strict),
    'eval_type_error',
    'regex.template_match: operand 4 must be string but got number',
  );
  // Without strict, a builtin error leaves the call undefined.
  assert.deepEqual(JSON.parse(run('x := regex.template_match(input.n, "x", "{", "}")', { input: '{"n": 1}' })), []);
});

test('template_match: delimiter length errors count bytes, as Go does', () => {
  assertRegoError(
    () => run('regex.template_match("x", "x", "", "}")', { strict: true }),
    'eval_builtin_error',
    'regex.template_match: start delimiter has to be exactly one character long but is 0 long',
  );
  assertRegoError(
    () => run('regex.template_match("x", "x", "{{", "}")', { strict: true }),
    'eval_builtin_error',
    'regex.template_match: start delimiter has to be exactly one character long but is 2 long',
  );
  // A two-byte delimiter is refused with its byte length.
  assertRegoError(
    () => run('regex.template_match("x", "x", "é", "}")', { strict: true }),
    'eval_builtin_error',
    'regex.template_match: start delimiter has to be exactly one character long but is 2 long',
  );
  // OPA's end-delimiter message names the start delimiter's length: always 1 by then.
  assertRegoError(
    () => run('regex.template_match("x", "x", "{", "}}")', { strict: true }),
    'eval_builtin_error',
    'regex.template_match: end delimiter has to be exactly one character long but is 1 long',
  );
});

test('template_match: unbalanced delimiters', () => {
  assertRegoError(
    () => run('regex.template_match("a{b", "ab", "{", "}")', { strict: true }),
    'eval_builtin_error',
    'regex.template_match: unbalanced braces in "a{b"',
  );
  assertRegoError(
    () => run('regex.template_match("a}b", "ab", "{", "}")', { strict: true }),
    'eval_builtin_error',
    'regex.template_match: unbalanced braces in "a}b"',
  );
  assertRegoError(
    () => run('regex.template_match("{a{b}", "ab", "{", "}")', { strict: true }),
    'eval_builtin_error',
    'regex.template_match: unbalanced braces in "{a{b}"',
  );
  // The same byte as both delimiters can never close.
  assertRegoError(
    () => run('regex.template_match("a|b|c", "abc", "|", "|")', { strict: true }),
    'eval_builtin_error',
    'regex.template_match: unbalanced braces in "a|b|c"',
  );
});

test('template_match: a bad placeholder reports its own anchored parse error', () => {
  assertRegoError(
    () => run('regex.template_match("a{[}", "ab", "{", "}")', { strict: true }),
    'eval_builtin_error',
    'regex.template_match: error parsing regexp: missing closing ]: `^[$`',
  );
});
