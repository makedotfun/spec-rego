// L021-not: negation. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const holds = (modules, query, input) => {
  const out = JSON.parse(rego({ modules, query, input }));
  return out.length > 0 ? out[0].expressions[0].value : undefined;
};
const rule = (body, imports = '') => [`package test\n${imports}\np if { ${body} }\n`];

test('undefined and false hold, defined does not', () => {
  assert.equal(holds(rule('not input.x'), 'data.test.p', '{}'), true);
  assert.equal(holds(rule('not input.x'), 'data.test.p', '{"x":false}'), true);
  assert.equal(holds(rule('not input.x'), 'data.test.p', '{"x":true}'), undefined);
  assert.equal(holds(rule('not 0'), 'data.test.p'), undefined);
  assert.equal(holds([], 'not false'), true);
});

test('explicit body and group, where the module enables them', () => {
  const imp = 'import future.keywords.not\n';
  assert.equal(holds(rule('not { input.a; input.b }', imp), 'data.test.p', '{"a":true}'), true);
  assert.equal(holds(rule('not { input.a; input.b }', imp), 'data.test.p', '{"a":true,"b":true}'), undefined);
  assert.equal(holds(rule('not (input.a or input.b)', 'import future.keywords\n'), 'data.test.p', '{}'), true);
  assert.equal(holds(rule('not { input.a } with input as {}', imp), 'data.test.p', '{"a":true}'), true);
});

test('without the import, braces are a set term', () => {
  assert.equal(holds(rule('not {1, 2}'), 'data.test.p'), undefined);
  assert.equal(holds(rule('not { input.a }'), 'data.test.p', '{}'), undefined);
});

test('parenthesised term with suffixes and operators', () => {
  const imp = 'import future.keywords.not\n';
  assert.equal(holds(rule('not ([1, 2])[0] == 2', imp), 'data.test.p'), true);
  assert.equal(holds(rule('not (1 + 2) == 4', imp), 'data.test.p'), true);
});

test('bindings do not escape, taken-out terms bind outside', () => {
  const modules = ['package test\nq contains 2\np := 1 if { not q[1] }\n'];
  assert.equal(holds(modules, 'data.test.p'), 1);
  assert.equal(holds(rule('x := 1; not input.a'), 'data.test.p', '{}'), true);
});
