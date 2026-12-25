// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors.
// Every expectation below was cross-checked directly against OPA v1.23.0 (`opa eval` over module-<i>.rego
// files). Parse errors compare by code alone (DESIGN.md "What a case compares"); the redeclared error's
// message is compared whole.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAnnotations } from '../src/compiler/annotations.js';
import { rego } from '../src/index.js';
import { parseModule } from '../src/parser/parser.js';

const evalValue = (modules, query = 'data.t.p') => {
  const rows = JSON.parse(rego({ modules, query }));
  return rows.map((r) => r.expressions[0].value);
};

function expectErr(modules, code, message, query = 'data.t.p') {
  assert.throws(
    () => rego({ modules, query }),
    (err) => {
      assert.equal(err.name, 'RegoError');
      assert.equal(err.code, code);
      if (message !== undefined) assert.equal(err.message, message);
      return true;
    },
  );
}

const parseErr = (modules, message) => expectErr(modules, 'rego_parse_error', message);

test('a block above a rule or a package attaches there, scope defaulting', () => {
  assert.deepEqual(evalValue(['# METADATA\n# title: pkg\npackage t\n# METADATA\n# title: rule\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['package t\np := 1\n']), [1]);
  const module = parseModule('# METADATA\n# title: pkg\npackage t\n# METADATA\n# title: rule\np := 1\n', 0);
  const annotations = parseAnnotations({ modules: [module], query: [], tree: null });
  assert.equal(annotations.length, 2);
  assert.equal(annotations[0].scope, 'package');
  assert.deepEqual(annotations[0].target, { kind: 'package', path: ['t'], ruleIndex: null });
  assert.equal(annotations[1].scope, 'rule');
  assert.equal(annotations[1].title, 'rule');
  assert.deepEqual(annotations[1].target, { kind: 'rule', path: ['t', 'p'], ruleIndex: 0 });
  assert.deepEqual(module.rules[0].annotations.map((a) => a.title), ['rule']);
});

test('what is not a METADATA block is an ordinary comment', () => {
  // Lowercase, and indented: no block, so even a bogus scope inside is just a comment.
  assert.deepEqual(evalValue(['package t\n# metadata\n# scope: bogus\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['package t\n # METADATA\n # scope: bogus\np := 1\n']), [1]);
  // No space after #, and trailing text after METADATA: both are blocks.
  assert.deepEqual(evalValue(['package t\n#METADATA\n#title: x\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['package t\n# METADATA extra\n# title: x\np := 1\n']), [1]);
  // An indented comment ends the block; the line after it is not YAML.
  assert.deepEqual(evalValue(['package t\n# METADATA\n# title: x\n # description: y\np := 1\n']), [1]);
});

test('an empty block and bad YAML are parse errors', () => {
  parseErr(['package t\n# METADATA\np := 1\n']);
  parseErr(['package t\n# METADATA\n#\np := 1\n']);
  parseErr(['package t\n# METADATA\n# - a\n# - b\np := 1\n']);
  parseErr(['package t\n# METADATA\n# just words\np := 1\n']);
  parseErr(['package t\n# METADATA\n# title: a\n# title: b\np := 1\n']);
  parseErr(['package t\n# METADATA\n# title: a: b\np := 1\n']);
  parseErr(['package t\n# METADATA\n# title: @foo\np := 1\n']);
  parseErr(['package t\n# METADATA\n# %YAML 1.2\n# ---\n# title: x\np := 1\n']);
  // A null document is an empty annotation; only the first document is read.
  assert.deepEqual(evalValue(['package t\n# METADATA\n# ~\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['package t\n# METADATA\n# ---\n# title: x\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['package t\n# METADATA\n# title: x\n# ---\n# title: y\np := 1\n']), [1]);
});

test('scopes: placement, defaults and entrypoint', () => {
  parseErr(['package t\n# METADATA\n# scope: bogus\np := 1\n'],
    "invalid annotation scope 'bogus'. Use one of 'rule', 'document', 'package', or 'subpackages'");
  parseErr(['package t\n# METADATA\n# scope: package\np := 1\n'],
    "annotation scope 'package' must be applied to package (have rule)");
  parseErr(['# METADATA\n# scope: document\npackage t\np := 1\n'],
    "annotation scope 'document' must be applied to rule (have package)");
  // Above an import the default scope is the invalid 'import'.
  parseErr(['package t\n# METADATA\n# title: x\nimport data.x\np := 1\n'],
    "invalid annotation scope 'import'. Use one of 'rule', 'document', 'package', or 'subpackages'");
  // Below every statement there is nothing to attach to.
  parseErr(['package t\np := 1\n# METADATA\n# title: x\n'],
    "invalid annotation scope ''. Use one of 'rule', 'document', 'package', or 'subpackages'");
  parseErr(['package t\np := 1\n# METADATA\n# scope: package\n# title: x\n'],
    "annotation scope 'package' must be applied to package");
  // Entrypoint stands at document or package scope; above a rule it implies document.
  assert.deepEqual(evalValue(['package t\n# METADATA\n# entrypoint: true\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['# METADATA\n# entrypoint: true\npackage t\np := 1\n']), [1]);
  parseErr(['package t\n# METADATA\n# entrypoint: true\n# scope: rule\np := 1\n'],
    "annotation entrypoint applied to non-document or package scope 'rule'");
  assert.deepEqual(evalValue(['package t\n# METADATA\n# entrypoint: false\n# scope: rule\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['# METADATA\n# scope: subpackages\npackage t\np := 1\n']), [1]);
});

test('entrypoint is a boolean with the YAML 1.1 spellings', () => {
  assert.deepEqual(evalValue(['package t\n# METADATA\n# entrypoint: yes\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['package t\n# METADATA\n# entrypoint: "yes"\np := 1\n']), [1]);
  parseErr(['package t\n# METADATA\n# entrypoint: "true"\np := 1\n']);
  parseErr(['package t\n# METADATA\n# entrypoint: 1\np := 1\n']);
});

test('a block inside a rule body attaches to the next statement', () => {
  assert.deepEqual(evalValue(['package t\np := 1 if {\n# METADATA\n# title: x\ntrue\n}\nq := 2\n'], 'data.t.q'), [2]);
  parseErr(['package t\np := 1 if {\n# METADATA\n# title: x\ntrue\n}\n']);
});

test('package, document and subpackages annotations are declared once per path', () => {
  expectErr([
    '# METADATA\n# title: a\npackage t\np := 1\n',
    '# METADATA\n# title: b\npackage t\nq := 2\n',
  ], 'rego_type_error', 'package annotation redeclared: module-0.rego:1');
  expectErr(['# METADATA\n# title: a\n# METADATA\n# title: b\npackage t\np := 1\n'],
    'rego_type_error', 'package annotation redeclared: module-0.rego:1');
  expectErr(['package t\n# METADATA\n# scope: document\np := 1\n# METADATA\n# scope: document\np := 2\n'],
    'rego_type_error', 'document annotation redeclared: module-0.rego:2', 'data.t');
  // Entrypoint above a rule implies document, and redeclares like one.
  expectErr(['package t\n# METADATA\n# entrypoint: true\np := 1\n# METADATA\n# entrypoint: true\np := 2\n'],
    'rego_type_error', 'document annotation redeclared: module-0.rego:2', 'data.t');
  // Document and subpackages share one tree: the same path collides either way round.
  expectErr([
    '# METADATA\n# scope: subpackages\npackage t.p\nq := 1\n',
    'package t\n# METADATA\n# scope: document\np := 2\n',
  ], 'rego_type_error', 'document annotation redeclared: module-0.rego:1', 'data.t');
  // Nested subpackages, and two rule-scope blocks on one rule, are fine.
  assert.deepEqual(evalValue([
    '# METADATA\n# scope: subpackages\npackage t\np := 1\n',
    '# METADATA\n# scope: subpackages\npackage t.u\nq := 2\n',
  ]), [1]);
  assert.deepEqual(evalValue(['package t\n# METADATA\n# title: a\n# METADATA\n# title: b\np := 1\n']), [1]);
});

test('modules are taken in file-name order for the redeclared check', () => {
  const modules = [];
  for (let i = 0; i < 11; i++) {
    if (i === 2) modules.push('# METADATA\n# title: a\npackage t\np := 1\n');
    else if (i === 10) modules.push('\n\n# METADATA\n# title: b\npackage t\nq := 2\n');
    else modules.push(`package u${i}\nr${i} := ${i}\n`);
  }
  // module-10.rego sorts before module-2.rego, so its annotation is the first.
  expectErr(modules, 'rego_type_error', 'package annotation redeclared: module-10.rego:3');
});

test('the fields: title, description, organizations, unknown fields', () => {
  assert.deepEqual(evalValue(['package t\n# METADATA\n# title: 42\np := 1\n']), [1]);
  parseErr(['package t\n# METADATA\n# title: [a]\np := 1\n']);
  assert.deepEqual(evalValue(['package t\n# METADATA\n# organizations: [~, Acme]\np := 1\n']), [1]);
  parseErr(['package t\n# METADATA\n# organizations: Acme\np := 1\n']);
  // An unknown field is ignored whole, duplicate keys inside it and all.
  assert.deepEqual(evalValue(['package t\n# METADATA\n# bogus:\n#   a: 1\n#   a: 2\n# title: x\np := 1\n']), [1]);
  // Field names are exact-case: Title is an unknown field.
  assert.deepEqual(evalValue(['package t\n# METADATA\n# Title: x\np := 1\n']), [1]);
});

test('authors and related resources', () => {
  assert.deepEqual(evalValue(['package t\n# METADATA\n# authors: [John Doe <j@x>, {name: Jane}]\np := 1\n']), [1]);
  parseErr(['package t\n# METADATA\n# authors:\n# - {}\np := 1\n']);
  parseErr(['package t\n# METADATA\n# authors:\n# - 42\np := 1\n']);
  parseErr(['package t\n# METADATA\n# authors: John\np := 1\n']);
  assert.deepEqual(evalValue(['package t\n# METADATA\n# related_resources: ["https://example.com/x"]\np := 1\n']), [1]);
  parseErr(['package t\n# METADATA\n# related_resources:\n# - ""\np := 1\n']);
  parseErr(['package t\n# METADATA\n# related_resources:\n# - description: hi\np := 1\n']);
  parseErr(['package t\n# METADATA\n# related_resources:\n# - "http://exa mple.com"\np := 1\n']);
});

test('schemas and compile', () => {
  assert.deepEqual(evalValue(['package t\n# METADATA\n# schemas:\n# - input: schema.input\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['package t\n# METADATA\n# schemas:\n# - input:\n#     type: object\np := 1\n']), [1]);
  parseErr(['package t\n# METADATA\n# schemas:\n# - data/servers: schema.servers\np := 1\n']);
  parseErr(['package t\n# METADATA\n# schemas:\n# - input: foo.bar\np := 1\n']);
  parseErr(['package t\n# METADATA\n# schemas:\n# - {}\np := 1\n']);
  parseErr(['package t\n# METADATA\n# schemas:\n# - input: 42\np := 1\n']);
  assert.deepEqual(evalValue(['package t\n# METADATA\n# compile:\n#   unknowns: [input.x]\n#   mask_rule: data.t.p\np := 1\n']), [1]);
  parseErr(['package t\n# METADATA\n# compile:\n#   unknowns: ["input..x"]\np := 1\n']);
  parseErr(['package t\n# METADATA\n# compile:\n#   mask_rule: "42"\np := 1\n']);
  parseErr(['package t\n# METADATA\n# compile: [1]\np := 1\n']);
});

test('custom and labels are mappings with string keys', () => {
  assert.deepEqual(evalValue(['package t\n# METADATA\n# custom: {n: 42, f: 1.5, s: x}\n# labels: {a: b}\np := 1\n']), [1]);
  assert.deepEqual(evalValue(['package t\n# METADATA\n# custom:\n#   42: x\np := 1\n']), [1]);
  parseErr(['package t\n# METADATA\n# custom: hello\np := 1\n']);
  parseErr(['package t\n# METADATA\n# custom:\n#   a:\n#     42: x\np := 1\n']);
});

test('the YAML forms a block may take', () => {
  const ok = (yaml) => assert.deepEqual(evalValue([`package t\n# METADATA\n${yaml}p := 1\n`]), [1]);
  ok('# description: |\n#   line one\n#   line two\n');
  ok('# description: >\n#   line one\n#   line two\n');
  ok('# description: line one\n#   line two\n');
  ok('# {title: x, scope: rule}\n');
  ok('# custom:\n#   a: &x 1\n#   b: *x\n');
  ok('# custom:\n#   base: &b {x: 1}\n#   derived:\n#     <<: *b\n#     y: 2\n');
  ok('# custom: {a: 1,\n#   b: 2}\n');
  ok('# title: "line one\n#   line two"\n');
  ok('# authors:\n# - John\n');
  ok('# ? title\n# : x\n');
  ok('# title: !mytag x\n');
  ok('# bogus: &a 1\n# custom:\n#   x: *a\n');
  parseErr(['package t\n# METADATA\n# bogus: *nope\n# title: x\np := 1\n']);
  parseErr(['package t\n# METADATA\n# title: *star\np := 1\n']);
});

test('rule annotations claim in order, document ones reach every rule of the path', () => {
  const text = 'package t\n# METADATA\n# scope: document\n# title: doc\np := 1\n'
    + '# METADATA\n# title: first\n# METADATA\n# title: second\np := 2 if { input.x }\n'
    + 'p := 3 if { input.y }\n';
  const module = parseModule(text, 0);
  parseAnnotations({ modules: [module], query: [], tree: null });
  const titles = module.rules.map((rule) => rule.annotations.map((a) => a.title));
  assert.deepEqual(titles, [['doc'], ['doc', 'first', 'second'], ['doc', 'first']]);
});
