// L021-not: negation `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// a negated literal holds once, binding nothing, exactly when its expression is false or undefined under the
// bindings around it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rego } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES = JSON.parse(readFileSync(join(HERE, '..', 'examples', 'L021-not.json'), 'utf8'));

// The bindings of `data.t.p = x` over one module whose rule `p` has `body`, or [] when `p` is undefined.
const run = (body, { imports = '', input, data, strict } = {}) => {
  const modules = [`package t\n${imports}\np if { ${body} }\n`];
  return JSON.parse(rego({ modules, query: 'data.t.p = x', input, data, strict })).map((row) => row.bindings.x);
};
const fails = (body, code, message, opts) => {
  assert.throws(() => run(body, opts), (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, code);
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
};

test('all examples/L021-not.json cases pass (14 OPA conformance cases)', () => {
  assert.equal(EXAMPLES.length, 14);
  for (const c of EXAMPLES) {
    const opts = { modules: c.modules ?? [], query: c.query, strict: c.strict === true };
    if (c.data !== undefined) opts.data = c.data;
    if (c.input !== undefined) opts.input = c.input;
    const rows = JSON.parse(rego(opts));
    assert.deepEqual(rows.map((row) => row.bindings ?? {}), c.expect.result, c.id);
  }
});

test('false and undefined hold; every other defined value does not', () => {
  assert.deepEqual(run('not false'), [true]);
  assert.deepEqual(run('not true'), []);
  assert.deepEqual(run('not null'), []);
  assert.deepEqual(run('not 0'), []);
  assert.deepEqual(run('not ""'), []);
  assert.deepEqual(run('not []'), []);
  assert.deepEqual(run('not input.missing', { input: '{}' }), [true]);
  assert.deepEqual(run('not input.a', { input: '{"a":false}' }), [true]);
  assert.deepEqual(run('not input.a', { input: '{"a":true}' }), []);
  assert.deepEqual(run('not input.a.b.c', { input: '{"a":{}}' }), [true]);
  assert.deepEqual(run('not data.missing.deep'), [true]);
  assert.deepEqual(run('x := false; not x'), [true]);
  assert.deepEqual(run('not 1 == 2'), [true]);
  assert.deepEqual(run('not 1 == 1'), []);
  assert.deepEqual(run('not 1 in [2]'), [true]);
  assert.deepEqual(run('not 1 in [1]'), []);
  assert.deepEqual(run('not "a", 2 in {"a": 1}'), [true]);
  assert.deepEqual(run('not "a", 1 in {"a": 1}'), []);
});

test('what is taken out of the expression is evaluated outside the negation', () => {
  // A query keeps `==` a call, so its undefined argument leaves the literal undefined; a module reads it as
  // `=` first, and the undefined side is inside the negation, which then holds.
  assert.deepEqual(JSON.parse(rego({ query: 'not input.missing == 1', input: '{}' })), []);
  assert.deepEqual(run('not input.missing == 1', { input: '{}' }), [true]);
  assert.deepEqual(run('not input.missing = 1', { input: '{}' }), [true]);
  assert.deepEqual(run('not count(input.missing) == 1', { input: '{}' }), []);
  assert.deepEqual(run('not count(input.a) == 1', { input: '{"a":[1]}' }), []);
  assert.deepEqual(run('not count(input.a) == 1', { input: '{"a":[1,2]}' }), [true]);
  assert.deepEqual(run('not 1 in input.missing', { input: '{}' }), []);
  assert.deepEqual(run('not [input.missing] = [1]', { input: '{}' }), []);
  // Importing the keyword evaluates all of it inside, so an undefined part makes the literal hold.
  const imports = 'import future.keywords.not';
  assert.deepEqual(run('not 1 in input.missing', { imports, input: '{}' }), [true]);
  assert.deepEqual(run('not [input.missing] = [1]', { imports, input: '{}' }), [true]);
  assert.deepEqual(run('not count(input.missing) == 1', { imports, input: '{}' }), [true]);
});

test('variables are bound around a negation, never by it', () => {
  assert.deepEqual(run('x = 2; not x = 1'), [true]);
  assert.deepEqual(run('not x = 1; x = 2'), [true]);
  assert.deepEqual(run('not x = 2; x = 2'), []);
  assert.deepEqual(run('x := 0; not input.a[x] == 2', { input: '{"a":[1]}' }), [true]);
  fails('not x = 1', 'rego_unsafe_var_error', 'var x is unsafe');
  fails('not input.a[x]', 'rego_unsafe_var_error', 'var x is unsafe');
  fails('not x := 1', 'rego_compile_error', 'cannot assign vars inside negated expression');
});

test('a negated explicit body or group, under the keyword imports', () => {
  const imports = 'import future.keywords';
  const input = '{"a":true,"b":false}';
  assert.deepEqual(run('not { input.a; input.b }', { imports, input }), [true]);
  assert.deepEqual(run('not { input.a; input.x > 0 }', { imports, input: '{"a":true,"x":5}' }), []);
  assert.deepEqual(run('not (input.a or input.b)', { imports, input }), []);
  assert.deepEqual(run('not (input.b or input.x < 0)', { imports, input: '{"b":false,"x":5}' }), [true]);
  assert.deepEqual(run('not { not input.a }', { imports, input }), [true]);
  assert.deepEqual(run('not { not input.a }', { imports, input: '{}' }), []);
  assert.deepEqual(run('not { x := 1 }', { imports }), []);
  assert.deepEqual(run('not { x := input.missing }', { imports, input: '{}' }), [true]);
  assert.deepEqual(run('not { input.a } and input.b', { imports, input: '{"b":true}' }), [true]);
  assert.deepEqual(run('not (input.a) and input.b', { imports, input: '{"b":true}' }), [true]);
  // Without the import, the braces are a set term and the parentheses a parenthesised term.
  assert.deepEqual(run('not {1, 2}'), []);
  assert.deepEqual(run('not (1 == 2)'), [true]);
  fails('not {1, 2}', 'rego_parse_error', undefined, { imports: 'import future.keywords.not' });
});

test('with modifiers apply to the whole negated literal', () => {
  assert.deepEqual(run('not input.a with input as {}', { input: '{"a":true}' }), [true]);
  assert.deepEqual(run('not input.a with input as {"a": true}', { input: '{}' }), []);
  assert.deepEqual(run('not input.x == 1 with input as {"x": 2}'), [true]);
  assert.deepEqual(run('not count(input.x) == 1 with input as {}'), []);
  assert.deepEqual(run('not input.x = 1 with input as {}'), [true]);
  const imports = 'import future.keywords.not';
  assert.deepEqual(run('not { input.a } with input as {}', { imports, input: '{"a":true}' }), [true]);
});

test('errors inside a negation: builtin errors and conflicts', () => {
  assert.deepEqual(run('not 1 / 0 == 1'), []);
  fails('not 1 / 0 == 1', 'eval_builtin_error', 'div: divide by zero', { strict: true });
  const modules = ['package t\np if { not data.t.q }\nq := 1\nq := 2\n'];
  assert.throws(() => rego({ modules, query: 'data.t.p = x' }),
    (err) => err.code === 'eval_conflict_error');
  fails('not nosuchfn(1)', 'rego_type_error', 'undefined function nosuchfn');
});

test('negation in queries, comprehensions and every bodies', () => {
  assert.deepEqual(JSON.parse(rego({ query: 'not false' })),
    [{ expressions: [{ text: 'not false', value: true }] }]);
  assert.deepEqual(JSON.parse(rego({ query: 'not true' })), []);
  assert.deepEqual(JSON.parse(rego({ query: 'x := [i | i := [1,2,3][_]; not i == 2]' }))
    .map((row) => row.bindings.x), [[1, 3]]);
  assert.deepEqual(run('every x in [1, 2] { not x == 3 }'), [true]);
  assert.deepEqual(run('every x in [1, 2] { not x == 2 }'), []);
});

test('some, every and a second not cannot be negated', () => {
  fails('not some x in [1]', 'rego_parse_error');
  fails('not some x', 'rego_parse_error');
  fails('not every x in [1] { x == 1 }', 'rego_parse_error');
  fails('not not input.a', 'rego_parse_error', undefined, { input: '{"a":true}' });
  fails('not', 'rego_parse_error');
});
