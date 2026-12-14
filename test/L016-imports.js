// L016-imports: Imports of data and input, the no-op imports, their errors.
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (module, input) => rego({ query: 'data.t.p', modules: [module], input });

function refused(module, code, message) {
  assert.throws(() => run(module), (err) => {
    assert.deepEqual([err.code, err.message], [code, message]);
    return true;
  });
}

test('an input import stands for the ref it names', () => {
  assert.equal(run('package t\nimport input.x.y\np := y', '{"x":{"y":7}}'),
    '[{"expressions":[{"text":"data.t.p","value":7}]}]');
  assert.equal(run('package t\nimport input.x as z\np := z.y', '{"x":{"y":7}}'),
    '[{"expressions":[{"text":"data.t.p","value":7}]}]');
  assert.equal(run('package t\nimport input.x\np := y if { some x; x = 1; y := x }', '{"x":7}'),
    '[{"expressions":[{"text":"data.t.p","value":1}]}]');
});

test('the no-op imports', () => {
  assert.equal(run('package t\nimport rego.v1\np := 1'),
    '[{"expressions":[{"text":"data.t.p","value":1}]}]');
  assert.equal(run('package t\nimport future.keywords.in\np := 1'),
    '[{"expressions":[{"text":"data.t.p","value":1}]}]');
});

test('an import refused', () => {
  refused('package t\nimport input.x\nimport data.a.x\np := x',
    'rego_compile_error', 'import must not shadow import input.x');
  refused('package t\nimport future.keywords.foo\np := 1',
    'rego_parse_error', 'unexpected keyword, must be one of [and contains every if in not or]');
  refused('package t\nimport future.keywords.in as x\np := 1',
    'rego_parse_error', '`future` imports cannot be aliased');
  refused('package t\nimport rego.foo\np := 1',
    'rego_parse_error', 'invalid import `rego.foo`, must be one of: `rego.v1`, `rego.v2`');
  refused('package t\nimport data.a.b as input\np := 1',
    'rego_parse_error', 'unexpected import alias, must not be a reserved name, got: input');
});
