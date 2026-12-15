// L096-metadata: rego.metadata.rule and rego.metadata.chain (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: the annotation object of the active rule, and the chain from the rule outward.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (modules, query) => JSON.parse(rego({ modules, query }))[0]?.bindings;

test('the examples: rule scope, document scope, package spanning modules', () => {
  const module = `# METADATA
# description: The Rego test suite
package testing

# METADATA
# title: Testing annotations
# authors:
# - The OPA contributors
p := x if {
\tx := rego.metadata.chain()
}
q := rego.metadata.rule()
`;
  assert.deepEqual(bound([module], 'x := data.testing.p').x, [
    {
      annotations: { authors: [{ name: 'The OPA contributors' }], scope: 'rule', title: 'Testing annotations' },
      path: ['testing', 'p'],
    },
    { annotations: { description: 'The Rego test suite', scope: 'package' }, path: ['testing'] },
  ]);
  assert.deepEqual(bound([module], 'x := data.testing.q').x, {});
  const spanning = bound(
    ['# METADATA\n# description: Across modules\npackage testing\n', 'package testing\n\np := rego.metadata.chain()\n'],
    'x := data.testing.p',
  );
  assert.deepEqual(spanning.x, [
    { path: ['testing', 'p'] },
    { annotations: { description: 'Across modules', scope: 'package' }, path: ['testing'] },
  ]);
});

test('no active rule in a query, and no annotations on a rule', () => {
  assert.deepEqual(bound([], 'x := rego.metadata.rule(); y := rego.metadata.chain()'), { x: {}, y: [] });
  const bare = bound(['package a.b\np := rego.metadata.chain()\nq := rego.metadata.rule()\n'], 'x := data.a.b.p; y := data.a.b.q');
  assert.deepEqual(bare, { x: [{ path: ['a', 'b', 'p'] }], y: {} });
});

test('chain order: rule blocks closest first, document, package, subpackages outward', () => {
  const modules = [
    '# METADATA\n# scope: subpackages\n# title: Root\npackage a\n',
    '# METADATA\n# scope: subpackages\n# title: Mid\npackage a.b\n',
    `# METADATA
# title: Pkg
package a.b.c

# METADATA
# scope: document
# title: Doc
p := "no" if { false }

# METADATA
# title: Far
# METADATA
# title: Near
p := rego.metadata.chain()
q := rego.metadata.rule()
`,
  ];
  const titles = bound(modules, 'x := data.a.b.c.p').x.map((entry) => entry.annotations?.title ?? null);
  assert.deepEqual(titles, ['Near', 'Far', 'Doc', 'Pkg', 'Mid', 'Root']);
  const paths = bound(modules, 'x := data.a.b.c.p').x.map((entry) => entry.path);
  assert.deepEqual(paths, [['a', 'b', 'c', 'p'], ['a', 'b', 'c', 'p'], ['a', 'b', 'c', 'p'], ['a', 'b', 'c'], ['a', 'b'], ['a']]);
  assert.deepEqual(bound(modules, 'x := data.a.b.c.q').x, {});
});

test('entrypoint above a rule defaults to document scope', () => {
  const module = 'package a\n\n# METADATA\n# entrypoint: true\n# title: Entry\np := rego.metadata.chain()\n';
  assert.deepEqual(bound([module], 'x := data.a.p').x, [
    { path: ['a', 'p'] },
    { annotations: { entrypoint: true, scope: 'document', title: 'Entry' }, path: ['a', 'p'] },
  ]);
});

test('every annotation field, shaped as OPA shapes it', () => {
  const module = `package a

# METADATA
# title: "Quoted: Title"
# description: |
#   Line one
#   Line two
# authors:
# - Jane Doe <jane@example.com>
# - name: John Doe
#   email: john@example.com
# organizations:
# - Acme Corp.
# related_resources:
# - https://example.com/docs
# - ref: https://example.com/spec
#   description: The spec
# schemas:
# - input: schema.input
# - data.acl: schema["acl-schema"]
# - input.x: {type: number}
# custom:
#   team: platform
#   priority: 3
#   ratio: 1.50
#   flags: [true, null]
# labels:
#   severity: high
# compile:
#   unknowns: [input.x]
p := rego.metadata.rule()
`;
  assert.deepEqual(bound([module], 'x := data.a.p').x, {
    authors: [{ email: 'jane@example.com', name: 'Jane Doe' }, { email: 'john@example.com', name: 'John Doe' }],
    custom: { flags: [true, null], priority: 3, ratio: 1.5, team: 'platform' },
    description: 'Line one\nLine two\n',
    labels: { severity: 'high' },
    organizations: ['Acme Corp.'],
    related_resources: [{ ref: 'https://example.com/docs' }, { description: 'The spec', ref: 'https://example.com/spec' }],
    schemas: [
      { path: ['input'], schema: ['schema', 'input'] },
      { path: ['data', 'acl'], schema: ['schema', 'acl-schema'] },
      { definition: { type: 'number' }, path: ['input', 'x'] },
    ],
    scope: 'rule',
    title: 'Quoted: Title',
  });
});

test('empty fields are omitted; scope alone remains', () => {
  const module = 'package a\n\n# METADATA\n# title: ""\n# authors: []\n# custom: {}\n# entrypoint: false\np := rego.metadata.rule()\n';
  assert.deepEqual(bound([module], 'x := data.a.p').x, { scope: 'rule' });
});

test('the active rule is the lexically enclosing one', () => {
  const module = `package a

# METADATA
# title: Fn
f(x) := rego.metadata.rule()

# METADATA
# title: Caller
p := f(1)

# METADATA
# title: ElseRule
q := 1 if { false } else := rego.metadata.rule() if { true }

# METADATA
# title: Compr
r := [rego.metadata.rule().title | true]
`;
  assert.equal(bound([module], 'x := data.a.p').x.title, 'Fn');
  assert.equal(bound([module], 'x := data.a.q').x.title, 'ElseRule');
  assert.deepEqual(bound([module], 'x := data.a.r').x, ['Compr']);
});

test('partial and ref-head rules carry their ground path', () => {
  const module = `package a

# METADATA
# title: SetRule
s contains rego.metadata.chain()

# METADATA
# title: Ref
p.q[r] := rego.metadata.chain() if { r := "r" }
`;
  const out = bound([module], 'x := data.a.s; y := data.a.p.q');
  assert.deepEqual(out.x, [[{ annotations: { scope: 'rule', title: 'SetRule' }, path: ['a', 's'] }]]);
  assert.deepEqual(out.y, { r: [{ annotations: { scope: 'rule', title: 'Ref' }, path: ['a', 'p', 'q'] }] });
});

test('placement: a gapped block still attaches below; an indented block is ignored', () => {
  const gapped = 'package a\n\n# METADATA\n# title: Gapped\n\n\np := rego.metadata.rule()\n';
  assert.equal(bound([gapped], 'x := data.a.p').x.title, 'Gapped');
  const indented = 'package a\n\n  # METADATA\n  # title: Indented\np := rego.metadata.rule()\n';
  assert.deepEqual(bound([indented], 'x := data.a.p').x, {});
});

test('the output-argument form and document scope across modules', () => {
  const out = 'package a\n\n# METADATA\n# title: Out\np := x if { rego.metadata.rule(x) }\n';
  assert.equal(bound([out], 'x := data.a.p').x.title, 'Out');
  const across = bound(
    ['package a\n\n# METADATA\n# scope: document\n# title: Doc\np := "no" if { false }\n', 'package a\n\np := rego.metadata.chain()\n'],
    'x := data.a.p',
  );
  assert.deepEqual(across.x, [
    { path: ['a', 'p'] },
    { annotations: { scope: 'document', title: 'Doc' }, path: ['a', 'p'] },
  ]);
});
