// L095-annotations: METADATA comment blocks. Expected outcomes are OPA v1.23.0's: annotations are
// read in its parser, so a block's YAML, field types, scope fit and entrypoint scope are
// rego_parse_errors; a package, document or subpackages annotation declared twice for one path is a
// rego_type_error naming where the first stands. Valid annotations change no result (reading them
// back is L096-metadata).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const ok = (modules, query = 'data.a.p = x') => {
  const out = rego({ modules: Array.isArray(modules) ? modules : [modules], query });
  assert.match(out, /"x":1/, modules);
};
const fails = (modules, code, message) => {
  assert.throws(
    () => rego({ modules: Array.isArray(modules) ? modules : [modules], query: 'data.a.p = x' }),
    (err) => {
      assert.equal(err.code, code, modules);
      if (message !== undefined) assert.equal(err.message, message, modules);
      return true;
    },
  );
};
const parseFails = (modules, message) => fails(modules, 'rego_parse_error', message);
// A rule annotation whose YAML is `yaml`, in package a with p := 1 below it.
const annotated = (yaml) =>
  `package a\n# METADATA\n${yaml.split('\n').map((line) => `#${line === '' ? '' : ` ${line}`}`).join('\n')}\np := 1\n`;

test('valid package, rule, document and subpackages annotations', () => {
  ok('# METADATA\n# description: The test suite\npackage a\n\n# METADATA\n# title: P\n# authors:\n# - The OPA contributors\np := 1\n');
  ok(annotated('scope: document\ntitle: P\nentrypoint: true'));
  ok('# METADATA\n# scope: subpackages\n# organizations:\n# - Acme Corp.\npackage a\np := 1\n');
  ok(annotated('entrypoint: true')); // implied document scope
  ok('# METADATA\n# entrypoint: true\npackage a\np := 1\n'); // implied package scope
  ok('package a\n# METADATA\n# title: x\n# METADATA\n# title: y\np := 1\n'); // two blocks, one rule
  ok('package a\n# METADATA\n# title: x\n\n# a note\np := 1\n'); // a blank line ends the block
  ok('package a\n  # METADATA\n  # title: [not yaml\np := 1\n'); // indented: not a block at all
  ok('package a\n## METADATA\n# title: [not yaml\np := 1\n');
  ok(annotated('whatever: [1, {x: y}]')); // unknown fields are ignored
  ok(annotated('~')); // a null document is an empty annotation
});

test('the YAML of a block: mappings, sequences, flow, scalars, anchors', () => {
  ok(annotated('authors:\n- name: Bob\n  email: b@example.com\n- Ann <a@example.com>'));
  ok(annotated('authors: [{name: Bob}, "Ann"]\norganizations: [Acme, Globex]'));
  ok(annotated('description: |\n  first\n  second\ntitle: "a: b"'));
  ok(annotated('description: >\n  first\n  second\n\n  new paragraph'));
  ok(annotated("title: 'it''s'\ndescription: a long\n  description"));
  ok(annotated('custom:\n  base: &base\n    x: 1\n  derived:\n    <<: *base\n    y: 2'));
  ok(annotated('custom: {a: [1, true, null, 1.5], b: {c: yes}}'));
  ok(annotated('---\ntitle: x'));
  ok(annotated('title: yes')); // a YAML 1.1 boolean spelling is a string outside a bool field
  ok(annotated('entrypoint: yes')); // and a boolean in one
  ok(annotated('title: 2024-01-01'));
  ok(annotated('title: !!str 123'));
  parseFails(annotated('title: [1,'));
  parseFails(annotated('title: x\ntitle: y')); // duplicate keys
  parseFails(annotated('custom: {a: 1, a: 2}'));
  parseFails(annotated('title: "unclosed'));
  parseFails(annotated('just text'));
  parseFails(annotated('- a\n- b'));
  parseFails('package a\n# METADATA\n#\ttitle: x\np := 1\n'); // a tab cannot indent YAML
  parseFails('package a\n# METADATA\np := 1\n', 'expected METADATA block, found whitespace');
  parseFails('package a\n# METADATA\n# title: x\n# a note\np := 1\n'); // the note is YAML too
});

test('field types are the raw annotation struct\u2019s', () => {
  parseFails(annotated('title: 123'));
  parseFails(annotated('title: true'));
  parseFails(annotated('scope: [rule]'));
  parseFails(annotated('entrypoint: "true"'));
  parseFails(annotated('organizations: Acme'));
  parseFails(annotated('organizations: [1]'));
  ok(annotated('title:\nscope:\nentrypoint:\norganizations: [~, Acme]')); // nulls are zero values
  parseFails(annotated('authors: Bob'));
  parseFails(annotated('authors: [""]'));
  parseFails(annotated('authors: [{}]'));
  ok(annotated('authors: [{email: b@example.com}]'));
  parseFails(annotated('related_resources: [""]'));
  parseFails(annotated('related_resources: [{description: x}]'));
  parseFails(annotated('related_resources: [42]'));
  ok(annotated('related_resources:\n- https://example.com/docs\n- ref: https://example.com/more\n  description: More'));
  parseFails(annotated('custom: [1]'));
  parseFails(annotated('custom:\n  a:\n    1: x')); // nested mapping keys must be strings
  ok(annotated('custom:\n  a:\n    yes: x\nlabels:\n  team: blue'));
});

test('schemas and compile annotations are validated', () => {
  ok(annotated('schemas:\n- input: schema.input\n- data.x:\n    type: object'));
  parseFails(annotated('schemas:\n- input: other.input'), 'invalid schema reference');
  parseFails(annotated('schemas:\n- "input.x()": schema.x'), 'invalid document reference');
  parseFails(annotated('schemas: [{}]'), 'invalid document reference');
  parseFails(annotated('schemas:\n- input: [1]'));
  ok(annotated('compile:\n  unknowns: [input.x, data.y]\n  mask_rule: data.a.mask'));
  parseFails(annotated('compile:\n  unknowns: ["input.x =="]'));
  parseFails(annotated('compile:\n  mask_rule: "1"'));
  ok(annotated('compile:\n  unknowns: [42]\n  mask_rule: 42')); // non-strings are skipped, as OPA does
});

test('placement and scope fit', () => {
  parseFails('# METADATA\n# scope: rule\npackage a\np := 1\n',
    "annotation scope 'rule' must be applied to rule (have package)");
  parseFails(annotated('scope: package'),
    "annotation scope 'package' must be applied to package (have rule)");
  parseFails(annotated('scope: everywhere'),
    "invalid annotation scope 'everywhere'. Use one of 'rule', 'document', 'package', or 'subpackages'");
  parseFails('package a\n# METADATA\n# title: x\nimport data.b\np := 1\n',
    "invalid annotation scope 'import'. Use one of 'rule', 'document', 'package', or 'subpackages'");
  parseFails('package a\np := 1\n# METADATA\n# title: x\n',
    "invalid annotation scope ''. Use one of 'rule', 'document', 'package', or 'subpackages'");
  parseFails(annotated('entrypoint: true\nscope: rule'),
    "annotation entrypoint applied to non-document or package scope 'rule'");
  parseFails('# METADATA\n# entrypoint: true\n# scope: subpackages\npackage a\np := 1\n',
    "annotation entrypoint applied to non-document or package scope 'subpackages'");
  // A block inside a rule body attaches to the next rule, and to nothing when there is none.
  ok('package a\np := 1 if {\n# METADATA\n# title: x\ntrue\n}\nq := 2\n');
  parseFails('package a\np := 1 if {\n# METADATA\n# title: x\ntrue\n}\n');
});

test('a scope declared twice for one path is redeclared', () => {
  fails(['# METADATA\n# title: x\npackage a\np := 1\n', '# METADATA\n# title: y\npackage a\nq := 2\n'],
    'rego_type_error', 'package annotation redeclared: module-0.rego:1');
  fails(annotated('scope: document') + '# METADATA\n# scope: document\np := 1\n',
    'rego_type_error', 'document annotation redeclared: module-0.rego:2');
  fails(['# METADATA\n# scope: subpackages\npackage a\np := 1\n',
    '# METADATA\n# scope: subpackages\npackage a\nq := 2\n'],
    'rego_type_error', 'subpackages annotation redeclared: module-0.rego:1');
  // Package and subpackages at one path, and rule scope repeated, are fine.
  ok(['# METADATA\n# title: x\npackage a\np := 1\n',
    '# METADATA\n# scope: subpackages\npackage a\nq := 2\n']);
  ok(annotated('title: x') + '# METADATA\n# title: y\np := 1\n');
});

test('annotation parse errors precede compile errors, as OPA\u2019s parser raises them', () => {
  parseFails('package a\nimport data.b\nimport data.b\n# METADATA\n# title: [bad\np := 1\n');
  fails('package a\nimport data.b\nimport data.b\n# METADATA\n# title: x\np := 1\n',
    'rego_compile_error', 'import must not shadow import data.b');
});
