// L095-annotations: METADATA comment blocks (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// valid blocks compile and attach; malformed ones are rego_compile_error.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (module, query = 'data.test.p = x') => rego({ modules: [module], query });
const fails = (module) => assert.throws(() => run(module), (e) => e.code === 'rego_compile_error');

test('package and rule annotations compile', () => {
  const out = run(`# METADATA
# description: The test package
package test

# METADATA
# title: A rule
# authors:
# - Jane Doe <jane@example.com>
# - name: John Doe
#   email: john@example.com
p := 1
`);
  assert.equal(JSON.parse(out)[0].bindings.x, 1);
});

test('document, subpackages, entrypoint, schemas and custom compile', () => {
  run(`# METADATA
# scope: subpackages
# title: Everything below
package test

# METADATA
# scope: document
# entrypoint: true
# schemas:
# - input: schema.input
#   definition:
#     type: object
# custom:
#   team: platform
#   priority: 3
p := 1
`);
});

test('organizations and related resources, string and mapping forms', () => {
  run(`package test

# METADATA
# organizations:
# - Acme
# - name: Globex
# related_resources:
# - https://example.com/docs
# - ref: https://example.com/spec
#   description: The spec
p := 1
`);
});

test('a plain comment is not an annotation', () => {
  run('package test\n\n# just a comment\n# title: nope\np := 1\n');
});

test('unknown field, bad scope and wrong shapes are compile errors', () => {
  fails('package test\n\n# METADATA\n# titel: typo\np := 1\n');
  fails('package test\n\n# METADATA\n# scope: everywhere\np := 1\n');
  fails('package test\n\n# METADATA\n# entrypoint: yes-please\np := 1\n');
  fails('package test\n\n# METADATA\n# authors: Jane\np := 1\n');
  fails('package test\n\n# METADATA\n# title: 42\np := 1\n');
});

test('scope must fit its placement', () => {
  fails('# METADATA\n# scope: document\npackage test\n\np := 1\n');
  fails('package test\n\n# METADATA\n# scope: package\np := 1\n');
  fails('package test\n\n# METADATA\n# scope: subpackages\np := 1\n');
});

test('a detached block is a compile error', () => {
  fails('package test\n\np := 1\n\n# METADATA\n# title: Lost\n\nq := 2\n');
});

test('invalid YAML is a compile error', () => {
  fails('package test\n\n# METADATA\n# - just\n# - a list\np := 1\n');
  fails('package test\n\n# METADATA\np := 1\n');
});
