// L022-some: `some x, y` declared locals (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, input: '{"foos":[2,1,0],"obj":{"a":1}}', ...extra });

test('a declared local is bound by later literals', () => {
  assert.equal(
    run('some foo; foo == input.foos[foo]'),
    '[{"bindings":{"foo":1},"expressions":[{"text":"some foo","value":true},{"text":"foo == input.foos[foo]","value":true}]}]',
  );
});

test('several variables declare at once', () => {
  assert.equal(
    run('some x, y; x = 1; y = x + 1; y'),
    '[{"bindings":{"x":1,"y":2},"expressions":[{"text":"some x, y","value":true},{"text":"x = 1","value":true},{"text":"y = x + 1","value":true},{"text":"y","value":2}]}]',
  );
});

test('a declared variable is not assigned with :=', () => {
  // OPA: `:=` declares its target itself, so a name `some` declared is declared above.
  assert.throws(() => run('some x; x := 1'), (err) => err.code === 'rego_compile_error' && err.message === 'var x declared above');
});

test('some … in still hands over, patterns included', () => {
  assert.equal(run('some x in input.foos; x == 1').includes('"x":1'), true);
  assert.equal(run('some k, v in input.obj; v == 1').includes('"k":"a"'), true);
  assert.equal(run('some {"a": v} in [input.obj]; v == 1').includes('"v":1'), true);
});

test('a declaration of a non-variable is a parse error', () => {
  assert.throws(() => run('some 1'), (err) => err.code === 'rego_parse_error');
  assert.throws(() => run('some x, "y"'), (err) => err.code === 'rego_parse_error');
});
