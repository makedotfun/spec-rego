import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { parseModule, parseQuery } from '../src/parser/parser.js';
import { compileProgram } from '../src/core/compile.js';
import { treeNodeAt } from '../src/compiler/modules.js';

test('tree includes packages and resolves calls and rule references', () => {
  const m = parseModule('package t\np := 1\nf(x) := x\nq := p\nr := f(1)\ns := count(input)');
  const p = compileProgram([m, parseModule('package empty')], parseQuery('data.t'));
  assert.equal(treeNodeAt(p.tree, ['empty']).rules, null);
  assert.equal(m.rules[2].value.kind, 'Ref');
  assert.deepEqual(m.rules[3].value.target, { kind: 'function', path: ['t', 'f'] });
  assert.deepEqual(m.rules[4].value.target, { kind: 'builtin', name: 'count' });
});
test('module filenames determine rule order; numeric keys retain text', () => {
  const modules = Array.from({ length: 12 }, (_, i) => parseModule(`package t\np := ${i}`, i));
  const p = compileProgram(modules, []);
  assert.deepEqual(treeNodeAt(p.tree, ['t', 'p']).rules.rules.map((r) => r.module), [0, 1, 10, 11, 2, 3, 4, 5, 6, 7, 8, 9]);
});
