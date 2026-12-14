// L022-some: `some x, y`: declared locals and their scope. Expected outcomes are OPA v1.23.0's.
//
// A `some` declaration is a local: it binds nothing by itself, it only declares. A comparison
// whose left side is an unbound declared variable finds it through the other side (OPA hoists
// the expression term); an ordered comparison flips when its operands swap.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const FOOS = '{"foos":[2,1,0]}';
const run = (query, input) => rego({ query, input });
const runModule = (module, query, input) => rego({ modules: [module], query, input });
const bindings = (query, input) => JSON.parse(run(query, input)).map((row) => JSON.stringify(row.bindings ?? {}));
const throwsCode = (fn) => {
  try {
    fn();
  } catch (err) {
    return err.code;
  }
  return null;
};

test('the ex2 fixpoint: a comparison binds through its other side', () => {
  assert.deepEqual(bindings('some foo; foo == input.foos[foo]', FOOS), ['{"foo":1}']);
  assert.deepEqual(bindings('some x; x < input.foos[x]', FOOS), ['{"x":0}']);
  assert.deepEqual(bindings('some x; x > input.foos[x]', FOOS), ['{"x":2}']);
  assert.deepEqual(bindings('some x; x != input.foos[x]', FOOS), ['{"x":0}', '{"x":2}']);
  assert.deepEqual(bindings('some x; x <= input.foos[x]', FOOS), ['{"x":0}', '{"x":1}']);
  assert.deepEqual(bindings('some x; x >= input.foos[x]', FOOS), ['{"x":1}', '{"x":2}']);
  assert.deepEqual(
    bindings('some x; equal(x, input.foos[x], y)', FOOS),
    ['{"x":0,"y":false}', '{"x":1,"y":true}', '{"x":2,"y":false}'],
  );
  // The `=` form and the ref-first form already worked; the retry must not change them.
  assert.deepEqual(bindings('some foo; foo = input.foos[foo]', FOOS), ['{"foo":1}']);
  assert.deepEqual(bindings('some foo; input.foos[foo] == foo', FOOS), ['{"foo":1}']);
  assert.deepEqual(bindings('x := 1; some foo; foo == input.foos[foo]', FOOS), ['{"foo":1,"x":1}']);
});

test('some in rules: the ex2 module', () => {
  const mod = 'package test\np := foo if { some foo; foo == input.foos[foo] }';
  assert.equal(runModule(mod, 'data.test.p', FOOS), '[{"expressions":[{"text":"data.test.p","value":1}]}]');
});

test('a some declaration contributes no query expression', () => {
  assert.equal(run('some x; x = 1'), '[{"bindings":{"x":1},"expressions":[{"text":"x = 1","value":true}]}]');
  assert.equal(
    run('some x, y; x = 1; y = 2'),
    '[{"bindings":{"x":1,"y":2},"expressions":[{"text":"x = 1","value":true},{"text":"y = 2","value":true}]}]',
  );
  // `some ... in ...` and `every` DO appear in the expressions, as OPA reports them.
  assert.equal(
    run('some x in [1, 2]; x = 1'),
    '[{"bindings":{"x":1},"expressions":[{"text":"some x in [1, 2]","value":true},{"text":"x = 1","value":true}]}]',
  );
  assert.equal(
    run('every x in [1] { x == 1 }'),
    '[{"expressions":[{"text":"every x in [1] { x == 1 }","value":true}]}]',
  );
});

test('some _ always errors; every _ does not', () => {
  assert.equal(throwsCode(() => run('some _; 1 = 1')), 'rego_compile_error');
  assert.equal(throwsCode(() => run('some _, x; x = 1')), 'rego_compile_error');
  assert.equal(run('every _ in [1] { true }'), '[{"expressions":[{"text":"every _ in [1] { true }","value":true}]}]');
});

test('declaration errors', () => {
  assert.equal(throwsCode(() => run('some x; some x')), 'rego_compile_error');
  assert.equal(throwsCode(() => run('x := 1; some x')), 'rego_compile_error');
  assert.equal(throwsCode(() => run('some x; x := 1')), 'rego_compile_error');
  assert.equal(throwsCode(() => run('some x; y := x')), 'rego_unsafe_var_error');
  assert.equal(throwsCode(() => run('some x; count([1], x)')), null);
  assert.equal(throwsCode(() => run('some x; input.foo[x]')), null);
});
