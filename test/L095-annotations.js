// L095-annotations: tests. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function outcome(modules, query = 'data') {
  try {
    return rego({ modules, query });
  } catch (e) {
    return `${e.code}: ${e.message}`;
  }
}

test('a valid block compiles and changes nothing', () => {
  const mod = '# METADATA\n# title: Pkg\npackage test\n\n# METADATA\n# title: Rule\n# authors:\n# - Alice <a@b>\np := 1\n';
  assert.equal(outcome([mod]), '[{"expressions":[{"text":"data","value":{"test":{"p":1}}}]}]');
});

test('scope and placement errors are parse errors', () => {
  for (const mod of [
    'package test\n# METADATA\n# scope: banana\np := 1\n',
    'package test\n# METADATA\n# scope: package\np := 1\n',
    '# METADATA\n# scope: rule\npackage test\np := 1\n',
    'package test\np := 1\n# METADATA\n# title: T\n',
    'package test\n# METADATA\np := 1\n',
    'package test\n# METADATA\n# title: [unclosed\np := 1\n',
    'package test\n# METADATA\n# scope: rule\n# entrypoint: true\np := 1\n',
  ]) {
    assert.match(outcome([mod]), /^rego_parse_error: /, mod);
  }
});

test('a redeclared package annotation is a type error naming the first', () => {
  const a = '# METADATA\n# title: A\npackage test\np := 1\n';
  const b = '# METADATA\n# title: B\npackage test\nq := 2\n';
  assert.equal(outcome([a, b]), 'rego_type_error: package annotation redeclared: module-0.rego:1');
});
