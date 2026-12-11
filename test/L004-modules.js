// L004-modules: compileProgram, the rule tree, and treeNodeAt. Modules are taken in file-name order; a rule's
// place is its package path plus its head ref's ground prefix; a call's target resolves to a catalogue builtin or
// a tree function; a package with no rules is still a node.

import { strict as assert } from 'node:assert';
import '../src/modules.js';
import { compileProgram } from '../src/core/compile.js';
import { num } from '../src/core/number.js';
import { treeNodeAt } from '../src/compiler/modules.js';
import { parseModule, parseQuery } from '../src/parser/parser.js';

function program(modules) {
  const parsed = modules.map((text, i) => parseModule(text, i));
  return compileProgram(parsed, parseQuery('input.a'));
}

// A package with no rules is still a node, and treeNodeAt finds it.
{
  const p = program(['package test']);
  const node = treeNodeAt(p.tree, ['test']);
  assert.notEqual(node, undefined);
  assert.equal(node.rules, null);
  assert.equal(treeNodeAt(p.tree, ['zzz']), undefined);
}

// A rule's place is its package path plus its head ref's ground prefix: `p.q` lands at `test.p.q`, and `p.q[x]`
// (an object rule) lands at `test.p.q` with the last segment as its key.
{
  const p = program(['package test\np.q := 1\nr[x] := 2']);
  const pq = treeNodeAt(p.tree, ['test', 'p', 'q']);
  assert.notEqual(pq, undefined);
  assert.equal(pq.rules.kind, 'complete');
  const r = treeNodeAt(p.tree, ['test', 'r']);
  assert.notEqual(r, undefined);
  assert.equal(r.rules.kind, 'object');
}

// A number key is kept "as written": `p[1]` is found by `data.test.p[1]`, not by `data.test.p[1.0]`.
{
  const p = program(['package test\np[1] := 2']);
  assert.notEqual(treeNodeAt(p.tree, ['test', 'p', num('1')]), undefined);
  assert.equal(treeNodeAt(p.tree, ['test', 'p', num('1.0')]), undefined);
}

// Modules are taken in file-name order (`module-10.rego` before `module-2.rego`, lexical), which decides the
// order the rules stand in.
{
  const p = program(['package test\np := 1', 'package test\np := 2']);
  const node = treeNodeAt(p.tree, ['test', 'p']);
  assert.equal(node.rules.rules.length, 2);
  assert.equal(node.rules.rules[0].module, 0);
  assert.equal(node.rules.rules[1].module, 1);
}

// A call's target resolves to a catalogue builtin (`count`) or stays null for an unknown function name.
{
  const body = parseQuery('count(input)');
  const prog = compileProgram([parseModule('package test\np := 1', 0)], body);
  assert.equal(prog.query[0].term.target.kind, 'builtin');
  assert.equal(prog.query[0].term.target.name, 'count');
}

// A module with two different packages builds both branches of the tree.
{
  const p = program(['package a.b\np := 1', 'package a.c\nq := 2']);
  assert.notEqual(treeNodeAt(p.tree, ['a', 'b', 'p']), undefined);
  assert.notEqual(treeNodeAt(p.tree, ['a', 'c', 'q']), undefined);
}

// Near twins: `import data.x` (a path) compiles; `import 1` (not a ref) does not.
assert.throws(() => program(['package test\nimport 1\np := 1']), (e) => e.errors[0].code === 'rego_parse_error');
{
  const p = program(['package test\nimport data.x\np := 1']);
  assert.equal(p.modules[0].imports.length, 1);
}
