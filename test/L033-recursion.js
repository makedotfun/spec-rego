// L033-recursion: recursive rule references are compile errors (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's. rego() throws a RegoError whose `errors`
// lists every error of the failing stage in OPA's order.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function errorsOf(modules, query = 'data.test') {
  try {
    rego({ modules, query });
  } catch (err) {
    assert.equal(err.name, 'RegoError');
    return err.errors;
  }
  return undefined;
}
const messages = (modules, query) => errorsOf(modules, query).map((e) => `${e.code}: ${e.message}`);

test('a rule reading itself, and a bare data read', () => {
  assert.deepEqual(messages(['package test\n\np := p\n']), [
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.p',
  ]);
  assert.deepEqual(messages(['package test\n\np := data\n']), [
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.p',
  ]);
});

test('mutual and longer cycles report every rule on the cycle, later first', () => {
  assert.deepEqual(messages(['package test\n\na := b\n\nb := a\n']), [
    'rego_recursion_error: rule data.test.b is recursive: data.test.b -> data.test.a -> data.test.b',
    'rego_recursion_error: rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.a',
  ]);
  const long = messages(['package test\n\na := b\n\nb := c\n\nc := d\n\nd := a\n']);
  assert.equal(long.length, 4);
  assert.equal(
    long[0],
    'rego_recursion_error: rule data.test.d is recursive: '
      + 'data.test.d -> data.test.a -> data.test.b -> data.test.c -> data.test.d',
  );
});

test('a dynamic segment is may-be-recursive with the closing values', () => {
  assert.deepEqual(messages(['package test\n\np := data[input.path]\n']), [
    'rego_recursion_error: rule data.test.p may be recursive: data.test.p -> data.test.p'
      + ' (data[input.path] refers to data.test.p if input.path is "test")',
  ]);
  assert.deepEqual(
    messages(['package test\n\ndeny contains m if {\n\tsome name in ["test", "other"]\n'
      + '\tsome m in data[name].deny\n}\n']),
    ['rego_recursion_error: rule data.test.deny may be recursive: data.test.deny -> data.test.deny'
      + ' (data[name].deny refers to data.test.deny if name is "test"'
      + ' (name is one of ["test", "other"]))'],
  );
});

test('a variable narrowed away from the cycle is not recursive', () => {
  assert.equal(
    errorsOf(['package test\n\np := data[name].p if { some name in ["other", "x"] }\n']),
    undefined,
  );
  assert.equal(errorsOf(['package test\n\np := data[name].p if { name := "other" }\n']), undefined);
  assert.deepEqual(messages(['package test\n\np := data[name].p if { name := "test" }\n']), [
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.p',
  ]);
});

test('acyclic reads, static prefixes and with replacements are not recursion', () => {
  assert.equal(errorsOf(['package test\n\na := 1\n\nb := a + 1\n']), undefined);
  assert.equal(errorsOf(['package test\n\np := data.other[input.path]\n']), undefined);
  assert.equal(
    errorsOf(['package test\n\nq := 1\n\np := 2 if { q == 1 with data.test.q as 3 }\n']),
    undefined,
  );
  // The replaced document itself is not read inside the literal.
  assert.equal(
    errorsOf(['package test\n\np := 1 if { p == 1 with data.test.p as 2 }\n']),
    undefined,
  );
  // The replacement value is read in the outer context.
  assert.match(
    messages(['package test\n\nq := 1\n\np := 2 if { q == 1 with data.test.q as p }\n'])[0],
    /rule data\.test\.p is recursive/,
  );
});

test('general ref heads do not collide past the ground prefix', () => {
  // Compiles (query 1: evaluating the document is the ref-heads leaf's guard).
  assert.equal(
    errorsOf(
      ['package test\n\np[x].foo := 1 if { x := "a" }\n\np[x].bar := p[x].foo if { x := "a" }\n'],
      '1',
    ),
    undefined,
  );
  assert.match(
    messages(['package test\n\np[x].foo := p[x].foo if { x := "a" }\n'], '1')[0],
    /rule data\.test\.p\[x\]\.foo is recursive/,
  );
});

test('recursive functions, else chains and defaults', () => {
  assert.match(
    messages(['package test\n\nf(x) := f(x)\n'])[0],
    /rule data\.test\.f is recursive: data\.test\.f -> data\.test\.f/,
  );
  assert.match(
    messages(['package test\n\np := 1 if { input.x } else := p\n'])[0],
    /rule data\.test\.p is recursive/,
  );
  assert.match(
    messages(['package test\n\ndefault p := 1\n\np := p if { input.x }\n'])[0],
    /rule data\.test\.p is recursive/,
  );
});

test('safety errors precede recursion, type errors follow it', () => {
  assert.deepEqual(messages(['package test\n\np := p if { x > 1 }\n']), [
    'rego_unsafe_var_error: var x is unsafe',
  ]);
  assert.match(
    messages(['package test\n\np := p + "s"\n'])[0],
    /^rego_recursion_error: rule data\.test\.p is recursive/,
  );
});
