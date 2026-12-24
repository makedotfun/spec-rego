// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors
// (DESIGN.md "Leaves"). Expectations cross-checked against OPA v1.23.0 (v1/ast/parser.go, annotations.go).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAnnotations } from '../src/compiler/annotations.js';
import { compileProgram } from '../src/core/compile.js';
import { parseModule } from '../src/parser/parser.js';
import { rego } from '../src/index.js';

const compile = (modules) => compileProgram(modules.map((m, i) => parseModule(m, i)), []);
const entries = (modules) => compile(modules).annotations;

function expectErr(modules, code, message) {
  assert.throws(
    () => rego({ modules, query: 'data' }),
    (err) => {
      assert.equal(err.name, 'RegoError');
      assert.equal(err.code, code);
      assert.equal(err.message, message);
      return true;
    },
  );
}
const parseErr = (modules, message) => expectErr(modules, 'rego_parse_error', message);

test('package and rule annotations attach with default scopes, in module order', () => {
  const program = compile([
    '# METADATA\n# description: The Rego test suite\npackage testing\n\n'
    + '# METADATA\n# title: Testing annotations\n# authors:\n# - The OPA contributors\np := 1\n',
  ]);
  assert.equal(typeof parseAnnotations, 'function');
  assert.deepEqual(program.annotations.map((e) => [e.scope, e.path, e.target]), [
    ['package', ['testing'], 'package'],
    ['rule', ['testing', 'p'], 'rule'],
  ]);
  assert.deepEqual(program.annotations[0].annotation, { scope: 'package', description: 'The Rego test suite' });
  assert.deepEqual(program.annotations[1].annotation, {
    scope: 'rule', title: 'Testing annotations', authors: [{ name: 'The OPA contributors' }],
  });
  assert.deepEqual(program.modules[0].rules[0].annotations, [program.annotations[1].annotation]);
  assert.deepEqual(program.modules[0].annotations, program.annotations);
});

test('document, subpackages and entrypoint scopes; entrypoint defaults to document', () => {
  const es = entries([
    '# METADATA\n# scope: subpackages\n# title: sub\npackage a.b\n\n'
    + '# METADATA\n# scope: document\n# title: doc\np := 1\n\n'
    + '# METADATA\n# entrypoint: true\nq := 2\n',
  ]);
  assert.deepEqual(es.map((e) => [e.scope, e.path]), [
    ['subpackages', ['a', 'b']],
    ['document', ['a', 'b', 'p']],
    ['document', ['a', 'b', 'q']],
  ]);
  assert.equal(es[2].annotation.entrypoint, true);
});

test('a document annotation reaches every rule of its path in the module; rule scope claims one rule', () => {
  const program = compile([
    'package t\n# METADATA\n# scope: document\n# title: doc\np := 1 if { false }\n'
    + '# METADATA\n# title: one\np := 2 if { false }\np := 3\n',
  ]);
  const titles = program.modules[0].rules.map((r) => r.annotations.map((a) => a.title));
  assert.deepEqual(titles, [['doc'], ['doc', 'one'], ['doc']]);
});

test('multiple blocks on one rule, comments and blank lines between block and rule', () => {
  const es = entries([
    'package t\n# METADATA\n# title: first\n# METADATA\n# title: second\n\n# an ordinary comment\np := 1\n',
  ]);
  assert.deepEqual(es.map((e) => e.annotation.title), ['first', 'second']);
  assert.ok(es.every((e) => e.scope === 'rule' && e.path.join('.') === 't.p'));
});

test('indented or trailing METADATA comments are ordinary comments', () => {
  const es = entries(['package t\n  # METADATA\n  # scope: bogus\np := 1 # METADATA\n']);
  assert.deepEqual(es, []);
  assert.equal(JSON.parse(rego({ modules: ['package t\np := 1 # METADATA\n'], query: 'data.t.p' }))[0].expressions[0].value, 1);
});

test('the full field set: organizations, related resources, authors, schemas, compile, custom, labels', () => {
  const [entry] = entries([
    'package t\n# METADATA\n# title: T\n# description: D\n# organizations: [Acme, Globex]\n'
    + '# related_resources:\n# - https://example.com/docs\n# - ref: https://example.com/rfc\n#   description: The RFC\n'
    + '# authors:\n# - Jane Doe <jane@example.com>\n# - name: John\n#   email: john@example.com\n# - <only@example.com>\n'
    + '# schemas:\n# - input: schema.input\n# - data.t.p:\n#     type: object\n# compile:\n#   unknowns: [input.x]\n#   mask_rule: data.t.mask\n'
    + '# custom:\n#   count: 3\n#   ratio: 1.5\n#   flags: [true, null]\n#   nested: {a: b}\n# labels:\n#   team: core\np := 1\n',
  ]);
  const a = entry.annotation;
  assert.deepEqual(a.organizations, ['Acme', 'Globex']);
  assert.deepEqual(a.related_resources, [
    { ref: 'https://example.com/docs' },
    { ref: 'https://example.com/rfc', description: 'The RFC' },
  ]);
  assert.deepEqual(a.authors, [
    { name: 'Jane Doe', email: 'jane@example.com' },
    { name: 'John', email: 'john@example.com' },
    { email: 'only@example.com' },
  ]);
  assert.deepEqual(a.schemas[0], { path: ['input'], schema: ['schema', 'input'] });
  assert.deepEqual(a.schemas[1].path, ['data', 't', 'p']);
  assert.equal(a.schemas[1].definition.get('type'), 'object');
  assert.deepEqual(a.compile, { unknowns: [['input', 'x']], mask_rule: ['data', 't', 'mask'] });
  assert.equal(a.custom.get('count').text, '3');
  assert.equal(a.labels.get('team'), 'core');
});

test('YAML forms: quoted, block scalars, flow, anchors, folded plain scalars, unknown fields ignored', () => {
  const [entry] = entries([
    'package t\n# METADATA\n# title: "Quoted: title"\n# description: |\n#   line one\n#   line two\n'
    + '# organizations: &orgs [Acme]\n# custom:\n#   again: *orgs\n#   folded: a long\n#     plain scalar\n#   single: \'it\'\'s\'\n'
    + '# unknown_field: whatever\n# entrypoints: true\np := 1\n',
  ]);
  assert.equal(entry.annotation.title, 'Quoted: title');
  assert.equal(entry.annotation.description, 'line one\nline two\n');
  assert.equal(entry.annotation.entrypoint, undefined);
  const custom = entry.annotation.custom;
  assert.deepEqual(custom.get('again'), ['Acme']);
  assert.equal(custom.get('folded'), 'a long plain scalar');
  assert.equal(custom.get('single'), "it's");
});

test('modules without METADATA compile unchanged; a package-only module annotates its package', () => {
  assert.deepEqual(entries(['package t\np := 1\n']), []);
  const es = entries(['# METADATA\n# description: pkg only\npackage testing\n', 'package testing\np := 1\n']);
  assert.deepEqual(es.map((e) => [e.scope, e.path, e.module]), [['package', ['testing'], 0]]);
});

test('scope and placement errors are OPA\'s', () => {
  parseErr(['package t\n# METADATA\n# scope: bogus\np := 1\n'],
    "invalid annotation scope 'bogus'. Use one of 'rule', 'document', 'package', or 'subpackages'");
  parseErr(['package t\n# METADATA\n# title: x\nimport data.x\np := 1\n'],
    "invalid annotation scope 'import'. Use one of 'rule', 'document', 'package', or 'subpackages'");
  parseErr(['# METADATA\n# scope: rule\npackage t\np := 1\n'],
    "annotation scope 'rule' must be applied to rule (have package)");
  parseErr(['package t\n# METADATA\n# scope: document\nimport data.x\np := 1\n'],
    "annotation scope 'document' must be applied to rule (have import)");
  parseErr(['package t\n# METADATA\n# scope: package\nimport data.x\np := 1\n'],
    "annotation scope 'package' must be applied to package (have import)");
  parseErr(['package t\np := 1\n# METADATA\n# scope: package\n'],
    "annotation scope 'package' must be applied to package");
  parseErr(['package t\n# METADATA\n# scope: rule\n# entrypoint: true\np := 1\n'],
    "annotation entrypoint applied to non-document or package scope 'rule'");
  parseErr(['# METADATA\n# scope: subpackages\n# entrypoint: true\npackage t\np := 1\n'],
    "annotation entrypoint applied to non-document or package scope 'subpackages'");
});

test('empty and malformed blocks', () => {
  parseErr(['package t\n# METADATA\np := 1\n'], 'expected METADATA block, found whitespace');
  parseErr(['package t\n# METADATA\n#\np := 1\n'], 'expected METADATA block, found whitespace');
  parseErr(['package t\n# METADATA\n# hello\np := 1\n'],
    'yaml: unmarshal errors:\n  line 1: cannot unmarshal !!str `hello` into ast.rawAnnotation');
  parseErr(['package t\n# METADATA\n# title: [a, b]\np := 1\n'],
    'yaml: unmarshal errors:\n  line 1: cannot unmarshal !!seq into string');
  parseErr(['package t\n# METADATA\n# title: 3\np := 1\n'],
    'yaml: unmarshal errors:\n  line 1: cannot unmarshal !!int `3` into string');
  parseErr(['package t\n# METADATA\n# entrypoint: yes\np := 1\n'],
    'yaml: unmarshal errors:\n  line 1: cannot unmarshal !!str `yes` into bool');
  parseErr(['package t\n# METADATA\n# organizations: Acme\np := 1\n'],
    'yaml: unmarshal errors:\n  line 1: cannot unmarshal !!str `Acme` into []string');
  parseErr(['package t\n# METADATA\n# custom: [1]\np := 1\n'],
    'yaml: unmarshal errors:\n  line 1: cannot unmarshal !!seq into map[string]interface {}');
});

test('author, related-resource, schema and custom field errors', () => {
  parseErr(['package t\n# METADATA\n# authors:\n# - {}\np := 1\n'],
    "invalid author definition map[]: 'name' and/or 'email' values required in object");
  parseErr(['package t\n# METADATA\n# authors: [3]\np := 1\n'],
    'invalid author definition 3: invalid value type, must be string or map');
  parseErr(['package t\n# METADATA\n# related_resources:\n# - description: no ref\np := 1\n'],
    "invalid related-resource definition map[description:no ref]: 'ref' value required in object");
  parseErr(['package t\n# METADATA\n# related_resources: [""]\np := 1\n'],
    'invalid related-resource definition : ref URL may not be empty string');
  parseErr(['package t\n# METADATA\n# schemas:\n# - "not a ref": schema.input\np := 1\n'],
    'invalid document reference');
  parseErr(['package t\n# METADATA\n# schemas:\n# - input: input.schema\np := 1\n'],
    'invalid schema reference');
  parseErr(['package t\n# METADATA\n# schemas:\n# - input: 3\np := 1\n'],
    'invalid schema declaration for path "input"');
  parseErr(['package t\n# METADATA\n# custom:\n#   1: x\np := 1\n'],
    'invalid map key type(s): ');
});

test('redeclared package, document and subpackages annotations', () => {
  expectErr([
    '# METADATA\n# title: a\npackage t\np := 1\n',
    '# METADATA\n# title: b\npackage t\nq := 2\n',
  ], 'rego_type_error', 'package annotation redeclared');
  expectErr([
    'package t\n# METADATA\n# scope: document\np := 1 if { false }\n# METADATA\n# scope: document\np := 2\n',
  ], 'rego_type_error', 'document annotation redeclared');
  expectErr([
    '# METADATA\n# scope: subpackages\npackage t\np := 1\n',
    '# METADATA\n# scope: subpackages\npackage t\nq := 2\n',
  ], 'rego_type_error', 'subpackages annotation redeclared');
  // Rule scope may repeat, and a package annotation beside a subpackages one is no clash.
  const es = entries([
    '# METADATA\n# scope: subpackages\npackage t\n# METADATA\n# title: a\np := 1 if { false }\n# METADATA\n# title: b\np := 2\n',
    '# METADATA\n# title: pkg\npackage t\nq := 3\n',
  ]);
  assert.equal(es.length, 4);
});

test('nested rule heads annotate their ground prefix', () => {
  const es = entries(['package a.b\n# METADATA\n# title: x\np.q.r := 1\n# METADATA\n# title: y\ns[x] := 2 if { x := "k" }\n']);
  assert.deepEqual(es.map((e) => e.path), [['a', 'b', 'p', 'q', 'r'], ['a', 'b', 's']]);
});
