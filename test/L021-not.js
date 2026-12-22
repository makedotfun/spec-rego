import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rego } from '../src/index.js';

const rows = (arg) => JSON.parse(rego(arg));
const holds = (query, input) =>
  rows({ query, ...(input === undefined ? {} : { input: JSON.stringify(input) }) }).length === 1;

test('not holds exactly when the expression has no solution', () => {
  assert.equal(holds('not false'), true);
  assert.equal(holds('not true'), false);
  assert.equal(holds('not input.x', {}), true);
  assert.equal(holds('not input.x', { x: false }), true);
  assert.equal(holds('not input.x', { x: 0 }), false);
  assert.equal(holds('x := 1; not x == 2'), true);
  assert.equal(holds('x := 1; not x == 1'), false);
  assert.equal(holds('not 3 in [1, 2]'), true);
  assert.equal(holds('not {1, 2}'), false);
});

test('not with a with modifier, and the unsafe variable error', () => {
  assert.equal(holds('not input.x with input as {}'), true);
  assert.equal(holds('not input.x with input as {"x": 1}'), false);
  assert.throws(() => rego({ query: 'not x = 1' }), /var x is unsafe/);
});

test('not { … } and not ( … ) in a module importing the keyword', () => {
  const modules = [
    'package negation\n\nimport future.keywords\n\np if {\n  not {\n    input.a\n    input.b\n  }\n}\n\n' +
      'q if {\n  not (input.a or input.b)\n}\n',
  ];
  const out = rows({ modules, query: 'data.negation = x' })[0].bindings.x;
  assert.deepEqual(out, { p: true, q: true });
  const out2 = rows({ modules, query: 'data.negation = x', input: '{"a": true, "b": true}' });
  assert.deepEqual(out2[0].bindings.x, {});
});
