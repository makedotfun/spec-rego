// L095-annotations: METADATA blocks, scopes and placement. Expectations cross-checked
// against OPA v1.23.0 (annotation failures are rego_parse_error, redeclared ones type errors).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (modules, query = 'data.test.p') => JSON.parse(rego({ modules, query }))[0].expressions[0].value;
const fails = (modules, code) => assert.throws(
  () => rego({ modules, query: 'data.test.p' }),
  (err) => err.code === code,
);

test('valid rule and package annotations compile and evaluate', () => {
  assert.equal(value(['package test\n# METADATA\n# title: Hi\n# entrypoint: true\np := 1\n']), 1);
  assert.equal(value(['# METADATA\n# title: Hi\n# authors:\n# - Alice <alice@example.com>\npackage test\np := 1\n']), 1);
  assert.equal(value(['package test\n# METADATA\n# custom:\n#   xs: [1, two, true]\n# schemas:\n# - input: {type: object}\np := 1\n']), 1);
});

test('bad YAML and bad field types are parse errors', () => {
  fails(['package test\n# METADATA\n# title: [unclosed\np := 1\n'], 'rego_parse_error');
  fails(['package test\n# METADATA\n# title: One\n# title: Two\np := 1\n'], 'rego_parse_error');
  fails(['package test\n# METADATA\n# entrypoint: notbool\np := 1\n'], 'rego_parse_error');
  fails(['package test\n# METADATA\n# authors: Alice\np := 1\n'], 'rego_parse_error');
  fails(['package test\n# METADATA\np := 1\n'], 'rego_parse_error');
});

test('scope must be known and match its target', () => {
  fails(['package test\n# METADATA\n# scope: bogus\np := 1\n'], 'rego_parse_error');
  fails(['package test\n# METADATA\n# scope: package\np := 1\n'], 'rego_parse_error');
  fails(['# METADATA\n# scope: rule\npackage test\np := 1\n'], 'rego_parse_error');
  fails(['package test\n# METADATA\n# title: Hi\nimport data.foo\np := 1\n'], 'rego_parse_error');
  fails(['package test\np := 1\n# METADATA\n# title: Hi\n'], 'rego_parse_error');
});

test('redeclared package and document annotations are type errors', () => {
  fails(['# METADATA\n# title: A\n# METADATA\n# title: B\npackage test\np := 1\n'], 'rego_type_error');
  fails(['package test\n# METADATA\n# scope: document\np := 1\n# METADATA\n# scope: document\np := 2 if { false }\n'], 'rego_type_error');
});
