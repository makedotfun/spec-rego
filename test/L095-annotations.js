// L095-annotations: METADATA blocks, their YAML, scopes, placement and errors (DESIGN.md "Leaves").

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (modules, query = 'data.test.p') => JSON.parse(rego({ modules, query }))[0].expressions[0].value;

function expectErr(modules, code, message) {
  assert.throws(
    () => rego({ modules, query: 'data.test.p' }),
    (err) => {
      assert.equal(err.name, 'RegoError');
      assert.equal(err.code, code);
      if (message !== undefined) assert.equal(err.message, message);
      return true;
    },
  );
}

test('a package block and a rule block compile and evaluate', () => {
  const mod = '# METADATA\n# title: pkg\n# authors:\n#   - Jane <jane@example.com>\npackage test\n\n'
    + '# METADATA\n# title: the rule\n# entrypoint: true\np := 1\n';
  assert.equal(value([mod]), 1);
});

test('document and subpackages scopes, back-to-back blocks', () => {
  const mod = '# METADATA\n# scope: subpackages\n# title: all\npackage test\n'
    + '# METADATA\n# scope: document\n# title: doc\n# METADATA\n# title: rule\np := 2\n';
  assert.equal(value([mod]), 2);
});

test('a block not at column 1 is ignored, a blank line ends a block', () => {
  assert.equal(value(['package test\n # METADATA\n # title: [bad\np := 3\n']), 3);
  assert.equal(value(['package test\n# METADATA\n# title: x\n\n# note: [bad\np := 4\n']), 4);
});

test('bad YAML, an empty block and a bad scope are parse errors', () => {
  expectErr(['package test\n# METADATA\n# title: [unclosed\np := 1\n'], 'rego_parse_error');
  expectErr(['package test\n# METADATA\np := 1\n'], 'rego_parse_error', 'expected METADATA block, found whitespace');
  expectErr(['package test\n# METADATA\n# scope: banana\np := 1\n'], 'rego_parse_error', "invalid annotation scope 'banana'");
  expectErr(['package test\np := 1\n# METADATA\n# title: x\n'], 'rego_parse_error', "invalid annotation scope ''");
});

test('entrypoint is refused outside rule and package scope', () => {
  const mod = 'package test\n# METADATA\n# scope: document\n# entrypoint: true\np := 1\n';
  expectErr([mod], 'rego_parse_error', "annotation entrypoint applied to non-rule or package scope 'document'");
});

test('authors, resources, custom and labels are checked', () => {
  expectErr(['package test\n# METADATA\n# authors:\n#   - {}\np := 1\n'], 'rego_parse_error');
  expectErr(['package test\n# METADATA\n# related_resources:\n#   - description: no ref\np := 1\n'], 'rego_parse_error');
  const ok = '# METADATA\n# scope: package\n# labels:\n#   service: authz\n# custom:\n#   owner: team\npackage test\np := 5\n';
  assert.equal(value([ok]), 5);
});

test('a document annotation may be specified only once per path', () => {
  const a = 'package test\n# METADATA\n# scope: document\n# title: a\np := 1\n';
  const b = 'package test\n# METADATA\n# scope: document\n# title: b\np := 1\nq := 2\n';
  expectErr([a, b], 'rego_compile_error');
});

test('schema annotations: a schema ref is undefined, an inline schema closes its value', () => {
  const ref = 'package test\n# METADATA\n# schemas:\n#   - input: schema.input\np := input.x\n';
  expectErr([ref], 'rego_type_error', 'undefined schema: schema.input');
  const inline = 'package test\n# METADATA\n# schemas:\n'
    + '#   - input: {type: object, properties: {x: {type: string}}, additionalProperties: false}\np := input.y\n';
  expectErr([inline], 'rego_type_error', 'undefined ref: input.y');
  const ok = inline.replace('input.y', 'input.x');
  assert.equal(JSON.parse(rego({ modules: [ok], query: 'data.test.p', input: '{"x":"a"}' }))[0].expressions[0].value, 'a');
});
