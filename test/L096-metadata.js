// L096-metadata: tests. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function value(modules, query = 'data.test.p') {
  const rows = JSON.parse(rego({ modules, query }));
  return rows[0].expressions[0].value;
}

test('rule and chain', () => {
  const mod = '# METADATA\n# title: Pkg\npackage test\n\n# METADATA\n# title: Rule\n# authors: [Alice <a@b>]\np := rego.metadata.chain()\n';
  assert.deepEqual(value([mod]), [
    { annotations: { authors: [{ email: 'a@b', name: 'Alice' }], scope: 'rule', title: 'Rule' }, path: ['test', 'p'] },
    { annotations: { scope: 'package', title: 'Pkg' }, path: ['test'] },
  ]);
  assert.deepEqual(value(['package test\np := rego.metadata.rule()\n']), {});
  assert.deepEqual(value(['package test\np := rego.metadata.chain()\n']), [{ path: ['test', 'p'] }]);
});

test('entrypoint defaults to document scope; rule is the first annotation', () => {
  const mod = 'package test\n# METADATA\n# title: First\n# METADATA\n# entrypoint: true\np := rego.metadata.chain()\n';
  assert.deepEqual(value([mod]), [
    { annotations: { scope: 'rule', title: 'First' }, path: ['test', 'p'] },
    { annotations: { entrypoint: true, scope: 'document' }, path: ['test', 'p'] },
  ]);
});
