// L095-annotations: METADATA blocks read, attached and checked as OPA v1.23.0 does. Every expectation below is OPA's
// own answer (`opa eval --format json` of the same module); a parse error is compared by its code alone.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.test') => rego({ modules, query });
const block = (yaml) => `# METADATA\n${yaml.split('\n').map((l) => `# ${l}`).join('\n')}\n`;
const onRule = (yaml) => `package test\n\n${block(yaml)}p := 1\n`;
const P = '[{"expressions":[{"text":"data.test","value":{"p":1}}]}]';
const parseError = (err) => err.name === 'RegoError' && err.code === 'rego_parse_error';
const typeError = (message) => (err) => err.code === 'rego_type_error' && err.message === message;

test('a valid block changes nothing the program answers', () => {
  const full = [
    'title: T', 'description: |', '  two', '  lines', 'authors:', '- Jane Doe <jane@x.com>', '- {name: Bob}',
    'organizations: [Acme, 3]', 'related_resources:', '- https://x.com', '- ref: https://y.com', 'schemas:',
    '- input: schema.input', '- data.x: {type: object}', 'custom:', '  tags: [a, b]', '  nested: {k: v, n: ~}',
    'labels:', '  1: one', 'entrypoint: on', 'scope: document', 'unknown: &a [x]', 'other: *a',
  ].join('\n');
  assert.equal(run([onRule(full)]), P);
  assert.equal(run([`${block('title: pkg')}package test\np := 1\n`]), P);
  assert.equal(run(['package test\n# metadata\n# title: [\np := 1\n']), P);
  assert.equal(run(['package test\np if {\n  # METADATA\n  # title: [\n  true\n}\n'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":true}]}]');
});

test('YAML yaml.v3 refuses is a parse error', () => {
  for (const yaml of [
    'title: [a', 'title: a: b', 'title: - a', 'custom:\n\tx: 1', 'title: a\n  b: c', 'title: "\\q"', 'title: @x',
    'title: *none', 'title: a\ntitle: b', 'custom:\n    a: 1\n  b: 2', 'description: |\n  a\n b', 'hello', '- a',
  ]) {
    assert.throws(() => run([onRule(yaml)]), parseError, yaml);
  }
  assert.throws(() => run(['package test\n\n# METADATA\np := 1\n']), parseError);
});

test('a value of the wrong type, or a field OPA refuses, is a parse error', () => {
  for (const yaml of [
    'title: {a: 1}', 'entrypoint: 1', 'entrypoint: "true"', 'organizations: acme', 'custom: [1]',
    'custom:\n  a:\n    1: x', 'authors:\n- 3', 'authors:\n- {name: " "}', 'related_resources:\n- {description: x}',
    'related_resources:\n- "http://[::1"', 'related_resources:\n- "1a:b"', 'schemas:\n- foo: schema.x',
    'schemas:\n- input: foo', 'compile:\n  mask_rule: "[1]"', 'compile:\n  unknowns: [foo]', 'title: !!int abc',
  ]) {
    assert.throws(() => run([onRule(yaml)]), parseError, yaml);
  }
  for (const yaml of ['title: 3', 'entrypoint: yes', 'labels:\n  1: x', 'custom:\n  a:\n    "1": x']) {
    assert.equal(run([onRule(yaml)]), P, yaml);
  }
});

test('a scope must fit the statement below the block', () => {
  for (const modules of [
    [onRule('scope: package')],
    [onRule('scope: subpackages')],
    [onRule('scope: nonsense')],
    [onRule('scope: rule\nentrypoint: true')],
    [`${block('scope: rule')}package test\np := 1\n`],
    [`${block('scope: document')}package test\n`],
    [`package test\n\n${block('title: a')}import data.x\n\np := 1\n`],
    [`package test\np := 1\n\n${block('title: floating')}`],
    ['package test\np if {\n# METADATA\n# title: a\n  true\n}\n'],
    [`${block('scope: subpackages\nentrypoint: true')}package test\np := 1\n`],
  ]) {
    assert.throws(() => run(modules), parseError, modules[0]);
  }
  assert.equal(run([onRule('entrypoint: true')]), P);
  assert.equal(run([`${block('entrypoint: true')}package test\np := 1\n`]), P);
});

test('a package, document or subpackages annotation declared twice is a type error naming the first', () => {
  const pkg = (title) => `${block(`title: ${title}`)}package test\n`;
  assert.throws(() => run([pkg('a'), pkg('b')]), typeError('package annotation redeclared: module-0.rego:1'));
  const doc = `package test\n\n${block('scope: document')}p := 1\n`;
  assert.throws(() => run([doc, doc]), typeError('document annotation redeclared: module-0.rego:3'));
  const modules = Array.from({ length: 11 }, () => 'package other\n');
  modules[2] = pkg('x');
  modules[10] = pkg('y');
  assert.throws(() => run(modules), typeError('package annotation redeclared: module-10.rego:1'));
  const twice = `package test\n\n${block('entrypoint: true')}p := 1\n\n${block('scope: document')}p := 1\n`;
  assert.throws(() => run([twice]), typeError('document annotation redeclared: module-0.rego:3'));
  const subpackages = `${block('scope: subpackages')}package test.p\n`;
  assert.throws(() => run([subpackages, doc]), typeError('document annotation redeclared: module-0.rego:1'));
  const rules = `package test\n\n${block('title: a')}${block('title: b')}p := 1\n`;
  assert.equal(run([rules]), P);
});

test('the annotation errors come before the errors of later checks', () => {
  assert.throws(() => run([onRule('title: [')], 'data.test.missing(1)'), parseError);
  const pkg = (title, rest = '') => `${block(`title: ${title}`)}package test\n${rest}`;
  assert.throws(
    () => run([pkg('a'), pkg('b', 'p := 1 + "a"\n')]),
    typeError('package annotation redeclared: module-0.rego:1'),
  );
});
