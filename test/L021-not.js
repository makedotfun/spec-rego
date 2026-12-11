// L021-not: negation `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes
// are OPA v1.23.0's; parse errors are compared by code only, as DESIGN.md says.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rule = (modules, query = 'data.t.p', input) => rego({ modules, input, query });
const p = (body, query = 'data.t.p', input) => rule([`package t\np if { ${body} }`], query, input);
const throwsCode = (fn, code) => {
  assert.throws(fn, (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, code);
    return true;
  });
};

test('a negated call or ref holds when it has no result', () => {
  const mod = 'package t\nf(x) := x if { x > 10 }\np if { not f(1) }\nq if { not f(20) }';
  assert.equal(rule([mod], 'data.t.p'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
  assert.equal(rule([mod], 'data.t.q'), '[]');
  assert.equal(p('not input.missing'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
  assert.equal(p('not input.a', 'data.t.p', '{"a":true}'), '[]');
  assert.equal(p('not input.a', 'data.t.p', '{"a":false}'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
});

test('a negated scalar and a negated comparison', () => {
  assert.equal(p('not false'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
  assert.equal(p('not true'), '[]');
  assert.equal(p('not count([1], 2)'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
  assert.equal(p('not count([1], 1)'), '[]');
  assert.equal(p('not true = false'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
  assert.equal(p('not 1 = 1'), '[]');
});

test('a negated literal may be bound by a later literal of the body', () => {
  assert.equal(
    rule(['package t\nf(x) := x\np := a if { not a = f(1); a = f(2) }'], 'data.t.p = x'),
    '[{"bindings":{"x":2},"expressions":[{"text":"data.t.p = x","value":true}]}]',
  );
});

test('a negated `or` needs its variables bound outside', () => {
  const orRule = (body, query = 'data.t.p', input) => rule([`package t\nimport future.keywords\np if { ${body} }`], query, input);
  throwsCode(
    () => orRule('not (x = 1 or x = 2)'),
    'rego_unsafe_var_error',
  );
  assert.equal(orRule('x := 1; not (x = 1 or x = 2)'), '[]');
  assert.equal(orRule('x := 3; not (x = 1 or x = 2)'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
  assert.equal(orRule('not (input.a or input.b)', 'data.t.p', '{"a":true,"b":false}'), '[]');
  assert.equal(
    orRule('not (input.a or input.b)', 'data.t.p', '{"a":false,"b":false}'),
    '[{"expressions":[{"text":"data.t.p","value":true}]}]',
  );
  throwsCode(() => p('not (x = 1 or x = 2)'), 'rego_parse_error');
});

test('a negated block holds when its body has no result', () => {
  const withImport = (body) => `package t\nimport future.keywords\np if { not { ${body} } }`;
  assert.equal(rule([withImport('z = 1')]), '[]');
  assert.equal(rule([withImport('1 = 1')]), '[]');
  assert.equal(rule([withImport('1 = 2')]), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
  assert.equal(rule([withImport('x := 1')]), '[]');
  assert.equal(rule([withImport('count([1, 2], n); n = 2')]), '[]');
  assert.equal(rule([withImport('count([1, 2], n); n = 3')]), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
  assert.equal(rule([withImport('input.y[z]')], 'data.t.p', '{"y":{}}'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
  assert.equal(rule([withImport('input.a; input.b')], 'data.t.p', '{"a":true,"b":false}'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
});

test('a block may bind its own variables by iteration', () => {
  const withImport = (body, input) => rule(
    [`package t\nimport future.keywords\np if { not { ${body} } }`],
    'data.t.p',
    input,
  );
  assert.equal(withImport('input.y[z]', '{"y":{"k":1}}'), '[]');
  assert.equal(withImport('input.y[z]', '{"y":{}}'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
});

test('an unsafe variable inside a block is refused', () => {
  assert.throws(
    () => rule(['package t\nimport future.keywords\np if { not { z } }']),
    (err) => {
      assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_unsafe_var_error', 'var z is unsafe']);
      return true;
    },
  );
  assert.throws(
    () => p('not input.y[z]'),
    (err) => {
      assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_unsafe_var_error', 'var z is unsafe']);
      return true;
    },
  );
});

test('`not` never negates `not`, `some` or `every`', () => {
  throwsCode(() => p('not not input.a'), 'rego_parse_error');
  throwsCode(() => p('not some x'), 'rego_parse_error');
  throwsCode(() => p('not some x in [1]'), 'rego_parse_error');
  throwsCode(() => p('not every x in [1] { x > 0 }'), 'rego_parse_error');
  throwsCode(() => p('not (not input.a)'), 'rego_parse_error');
});

test('braces after `not` are a set or object term without the import', () => {
  assert.equal(p('not {input.a}', 'data.t.p', '{"a":false}'), '[]');
  assert.equal(
    rule(['package t\nq if { input.a }\np if { not { q } }'], 'data.t.p', '{"a":false}'),
    '[]',
  );
  assert.equal(p('not [input.missing]'), '[]');
  assert.equal(p('not [1]'), '[]');
  assert.equal(p('not (input.missing)'), '[{"expressions":[{"text":"data.t.p","value":true}]}]');
});

test('braces after `not` with the import hold expressions, not a set', () => {
  const withImport = (body) => `package t\nimport future.keywords\np if { not { ${body} } }`;
  throwsCode(() => rule([withImport('1, 2')]), 'rego_parse_error');
  throwsCode(() => rule([withImport('a: 1')]), 'rego_parse_error');
  throwsCode(() => rule([withImport('x | input.a[x]')]), 'rego_parse_error');
  assert.equal(rule(['package t\nimport rego.v1\np if { not { 1, 2 } }']), '[]');
});

test('`import future.keywords.not` alone does not turn on `and` or `or`', () => {
  throwsCode(
    () => rule(['package t\nimport future.keywords.not\np if { not (input.a or input.b) }']),
    'rego_parse_error',
  );
  assert.equal(rule(['package t\nimport future.keywords.not\np if { not { z = 1 } }']), '[]');
});

test('a negated block in a query is a parse error', () => {
  throwsCode(() => rego({ query: 'not {input.a; input.b}' }), 'rego_parse_error');
  assert.equal(rego({ query: 'not input.a', input: '{"a":false}' }), '[{"expressions":[{"text":"not input.a","value":true}]}]');
  assert.equal(rego({ query: 'not {input.a}' }), '[]');
});
