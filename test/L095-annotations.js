// L095-annotations: METADATA blocks, scopes, placement and the annotation errors, cross-checked against
// OPA v1.23.0's documented behaviour.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const ok = (modules, query = 'data.a.p') => rego({ modules, query });
const err = (modules, code, message) => {
  assert.throws(() => rego({ modules, query: 'data.a.p' }), (e) => {
    assert.equal(e.name, 'RegoError');
    assert.equal(e.code, code);
    assert.equal(e.message, message);
    return true;
  });
};

test('valid blocks compile', () => {
  ok(['# METADATA\n# title: T\n# authors:\n# - Jane Doe <jane@example.com>\npackage a\np := 1']);
  ok(['package a\n# METADATA\n# scope: document\n# description: |\n#   line one\n#   line two\np := 1']);
  ok(['package a\n# METADATA\n# entrypoint: true\n# custom:\n#   severity: HIGH\n#   retries: 3\np := 1']);
  ok(['package a\n# METADATA\n# schemas:\n# - input: schema.input\n# - input.x: {type: number}\np := 1']);
  ok(['package a\n# METADATA\n# title: one\n# METADATA\n# scope: document\n# title: two\np := 1']);
  ok(['package a\n# an ordinary comment\np := 1']);
  ok(['package a\n  # METADATA\n  # scope: bogus\np := 1']); // not at column 1: ignored
  ok(['package a\n# METADATA\n# unknown_field: dropped\np := 1']);
});

test('scope and entrypoint errors', () => {
  err(['package a\n# METADATA\n# scope: bogus\np := 1'], 'rego_parse_error', "invalid annotation scope 'bogus'");
  err(['package a\np := 1\n# METADATA\n# title: dangling'], 'rego_parse_error', "invalid annotation scope ''");
  err(
    ['package a\n# METADATA\n# scope: rule\n# entrypoint: true\np := 1'],
    'rego_parse_error',
    "annotation entrypoint applied to non-document or package scope 'rule'",
  );
  err(
    ['package a\n# METADATA\n# scope: subpackages\n# entrypoint: true\np := 1'],
    'rego_parse_error',
    "annotation entrypoint applied to non-document or package scope 'subpackages'",
  );
});

test('redeclared once-per-path scopes', () => {
  err(
    ['# METADATA\n# description: one\npackage a\np := 1', '# METADATA\n# description: two\npackage a\nq := 2'],
    'rego_type_error',
    'package annotation redeclared',
  );
  err(
    ['package a\n# METADATA\n# scope: document\np := 1', 'package a\n# METADATA\n# scope: document\np := 2'],
    'rego_type_error',
    'document annotation redeclared',
  );
});

test('yaml errors', () => {
  assert.throws(
    () => rego({ modules: ['package a\n# METADATA\n# title: [unclosed\np := 1'], query: 'data.a.p' }),
    (e) => e.code === 'rego_parse_error' && e.message.startsWith('yaml: line 1:'),
  );
  assert.throws(
    () => rego({ modules: ['package a\n# METADATA\n# entrypoint: maybe\np := 1'], query: 'data.a.p' }),
    (e) => e.code === 'rego_parse_error' && e.message.startsWith('yaml: unmarshal errors:'),
  );
});
