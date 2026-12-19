// L095-annotations: METADATA comment blocks (DESIGN.md "Compile stages"): their YAML, scopes and placement, the
// annotation errors. Attachment is read off the parsed program; the refusals and a valid module are also run
// through rego() end to end.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { parseAnnotations } from '../src/compiler/annotations.js';
import { parseModule } from '../src/parser/parser.js';

const programOf = (...sources) => {
  const program = { modules: sources.map((s, i) => parseModule(s, i)), query: [], tree: null };
  parseAnnotations(program);
  return program;
};
const refused = (code, ...sources) => {
  assert.throws(() => programOf(...sources), (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, code, err.message);
    return true;
  });
};

test('package and rule blocks attach with their default scopes', () => {
  const program = programOf(
    '# METADATA\n# description: The Rego test suite\npackage testing\n\n'
    + '# METADATA\n# title: Testing annotations\n# authors:\n# - The OPA contributors\np := 1\n',
  );
  const [pkg] = program.modules[0].annotations;
  assert.equal(pkg.annotations.scope, 'package');
  assert.equal(pkg.annotations.description, 'The Rego test suite');
  assert.deepEqual(pkg.path, ['testing']);
  const [rule] = program.modules[0].rules[0].annotations;
  assert.equal(rule.annotations.scope, 'rule');
  assert.equal(rule.annotations.title, 'Testing annotations');
  assert.deepEqual(rule.annotations.authors, [{ name: 'The OPA contributors' }]);
  assert.deepEqual(rule.path, ['testing', 'p']);
  assert.equal(program.annotations.length, 2);
});

test('document scope, entrypoint implying it, subpackages on the package', () => {
  const program = programOf(
    '# METADATA\n# scope: subpackages\n# organizations: [Acme Corp.]\npackage a.b\n\n'
    + '# METADATA\n# scope: document\n# title: Doc\np := "foo"\n\n'
    + '# METADATA\n# entrypoint: true\nq := 1\n',
  );
  assert.equal(program.modules[0].annotations[0].annotations.scope, 'subpackages');
  assert.equal(program.modules[0].rules[0].annotations[0].annotations.scope, 'document');
  assert.equal(program.modules[0].rules[1].annotations[0].annotations.scope, 'document');
  assert.equal(program.modules[0].rules[1].annotations[0].annotations.entrypoint, true);
});

test('the full field set, YAML shapes included', () => {
  const source = [
    'package t', '',
    '# METADATA',
    '# title: "Quoted: title"',
    '# description: |',
    '#   line one',
    '#   line two',
    '# authors:',
    '# - Jane Doe <jane@example.com>',
    '# - name: John Doe',
    '#   email: john@example.com',
    '# related_resources:',
    '# - https://example.com/docs',
    '# - ref: https://example.com/rfc',
    '#   description: The RFC',
    '# schemas:',
    '# - input: schema.input',
    '# - path: data.acl',
    '#   schema: schema.acl',
    '# compile:',
    '#   unknowns: [input.doc]',
    '# custom:',
    '#   code: 401',
    '#   flags: [true, false, null]',
    '#   nested:',
    '#     deep: [1, {a: b}]',
    'p := 1', '',
  ].join('\n');
  const a = programOf(source).modules[0].rules[0].annotations[0].annotations;
  assert.equal(a.title, 'Quoted: title');
  assert.equal(a.description, 'line one\nline two\n');
  assert.deepEqual(a.authors, [
    { name: 'Jane Doe', email: 'jane@example.com' },
    { name: 'John Doe', email: 'john@example.com' },
  ]);
  assert.deepEqual(a.related_resources, [
    { ref: 'https://example.com/docs' },
    { ref: 'https://example.com/rfc', description: 'The RFC' },
  ]);
  assert.deepEqual(a.schemas, [
    { path: 'input', schema: 'schema.input' },
    { path: 'data.acl', schema: 'schema.acl' },
  ]);
  assert.deepEqual(a.compile, { unknowns: ['input.doc'] });
  assert.equal(a.custom.code.text, '401');
  assert.deepEqual(a.custom.flags, [true, false, null]);
  assert.equal(a.custom.nested.deep[0].text, '1');
});

test('folded scalars, single quotes and anchors', () => {
  const source = [
    'package t', '',
    '# METADATA',
    "# title: 'it''s fine'",
    '# description: >',
    '#   folded text',
    '#   more text',
    '# custom:',
    '#   base: &base',
    '#     x: 1',
    '#   copy: *base',
    'p := 1', '',
  ].join('\n');
  const a = programOf(source).modules[0].rules[0].annotations[0].annotations;
  assert.equal(a.title, "it's fine");
  assert.equal(a.description, 'folded text more text\n');
  assert.equal(a.custom.copy.x.text, '1');
});

test('placement: indented and in-body blocks are ordinary comments', () => {
  assert.equal(programOf('package t\n\n  # METADATA\n  # title: nope\np := 1\n').annotations.length, 0);
  assert.equal(
    programOf('package t\n\np := 1 if {\n# METADATA\n# title: nope\ntrue\n}\n').annotations.length,
    0,
  );
  const program = programOf('package t\n\n# METADATA\n# title: x\n\n# an ordinary note\np := 1\n');
  assert.equal(program.modules[0].rules[0].annotations[0].annotations.title, 'x');
});

test('placement and scope refusals', () => {
  refused('rego_parse_error', 'package t\n\np := 1\n\n# METADATA\n# title: dangling\n');
  refused('rego_parse_error', 'package t\n\n# METADATA\n# title: x\nimport data.lib\n\np := 1\n');
  refused('rego_parse_error', '# METADATA\n# scope: rule\npackage t\n\np := 1\n');
  refused('rego_parse_error', 'package t\n\n# METADATA\n# scope: package\np := 1\n');
  refused('rego_parse_error', 'package t\n\n# METADATA\n# scope: banana\np := 1\n');
  refused('rego_parse_error', 'package t\n\n# METADATA\n# scope: rule\n# entrypoint: true\np := 1\n');
});

test('field shape and YAML refusals', () => {
  for (const block of [
    '# title: 42',
    '# entrypoint: yes-please',
    '# authors: Jane',
    '# authors:\n# - {}',
    '# organizations: Acme',
    '# related_resources:\n# - not a url',
    '# schemas:\n# - path: input',
    '# custom: [1, 2]',
    '# bogus_field: x',
    '# title: [unclosed',
    '# title: a\n# title: b',
  ]) {
    refused('rego_parse_error', `package t\n\n# METADATA\n${block}\np := 1\n`);
  }
  refused('rego_parse_error', 'package t\n\n# METADATA\np := 1\n');
});

test('a document or package annotation is declared once per path', () => {
  refused(
    'rego_compile_error',
    'package t\n\n# METADATA\n# scope: document\n# title: a\np := 1\n',
    'package t\n\n# METADATA\n# scope: document\n# title: b\np := 2\n',
  );
  refused(
    'rego_compile_error',
    '# METADATA\n# title: a\npackage t\n\np := 1\n',
    '# METADATA\n# title: b\npackage t\n\nq := 2\n',
  );
  const program = programOf(
    '# METADATA\n# description: pkg\npackage testing\n',
    'package testing\n\np := 1\n',
  );
  assert.equal(program.annotations.length, 1);
});

test('through rego(): a valid module evaluates, a refused block throws its code', () => {
  const modules = ['# METADATA\n# title: pkg\npackage t\n\n# METADATA\n# title: rule\np := 1\n'];
  assert.match(rego({ modules, query: 'data.t.p = x' }), /"x":1/);
  assert.throws(
    () => rego({ modules: ['package t\n\n# METADATA\n# scope: banana\np := 1\n'], query: 'data.t.p = x' }),
    (err) => err.name === 'RegoError' && err.code === 'rego_parse_error',
  );
  assert.throws(
    () => rego({
      modules: [
        '# METADATA\n# title: a\npackage t\n\np := 1\n',
        '# METADATA\n# title: b\npackage t\n\nq := 2\n',
      ],
      query: 'data.t.p = x',
    }),
    (err) => err.name === 'RegoError' && err.code === 'rego_compile_error',
  );
});
