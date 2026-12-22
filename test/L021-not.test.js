// L021-not: negation, `not expr` and, where the keyword is imported, `not { ... }` / `not ( ... )`.
// Expected outcomes match OPA v1.23.0 (examples/L021-not.json is its conformance suite for the leaf).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rego } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES = JSON.parse(readFileSync(join(HERE, '..', 'examples', 'L021-not.json'), 'utf8'));

const run = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const holds = (query, opts) => run(query, opts).length === 1;
const module = (body, imports = '') => ({
  modules: [`package t\n${imports}p if { ${body} }\n`],
  query: 'data.t.p',
});

test('all examples/L021-not.json cases pass (14 OPA conformance cases)', () => {
  assert.equal(EXAMPLES.length, 14);
  for (const c of EXAMPLES) {
    const opts = { modules: c.modules ?? [], query: c.query, strict: c.strict === true };
    if (c.data !== undefined) opts.data = c.data;
    if (c.input !== undefined) opts.input = c.input;
    const rows = JSON.parse(rego(opts)).map((r) => r.bindings ?? {});
    const canon = (rs) => rs.map((r) => JSON.stringify(r)).sort();
    assert.deepEqual(canon(rows), canon(c.expect.result), c.id);
  }
});

test('a negated expression holds exactly when it has no solution', () => {
  assert.equal(holds('not false'), true);
  assert.equal(holds('not true'), false);
  assert.equal(holds('not input.x', { input: '{}' }), true);
  assert.equal(holds('not input.x', { input: '{"x":false}' }), true);
  assert.equal(holds('not input.x', { input: '{"x":true}' }), false);
  assert.equal(holds('not input.x = 1', { input: '{}' }), true);
  assert.equal(holds('not input.x = 1', { input: '{"x":1}' }), false);
  assert.equal(holds('not count([1, 2]) = 3'), true);
  assert.equal(holds('not startswith("a", "b")'), true);
  assert.equal(holds('x := 1; not x = 2'), true);
  assert.equal(holds('x := 3; not x in [1, 2]'), true);
});

test('with modifiers apply to the negated literal', () => {
  assert.equal(holds('not input.x with input as {}'), true);
  assert.equal(holds('not input.x with input as {"x":1}'), false);
});

test('not some, not every and not not are parse errors', () => {
  for (const q of ['not some x', 'not every x in [1] { x > 0 }', 'not not input.x']) {
    assert.throws(() => rego({ query: q }), (err) => err.code === 'rego_parse_error', q);
  }
});

test('an explicit body or group needs the keyword imported', () => {
  const fk = 'import future.keywords.not\n';
  assert.equal(holds('data.t.p', { ...module('not { input.a; input.b }', fk), input: '{"a":true}' }), true);
  assert.equal(holds('data.t.p', { ...module('not { input.a; input.b }', fk), input: '{"a":true,"b":true}' }), false);
  assert.equal(holds('data.t.p', { ...module('not { x := input.xs[_]; x > 10 }', fk), input: '{"xs":[1,20]}' }), false);
  assert.equal(holds('data.t.p', { ...module('not { x := input.xs[_]; x > 10 }', fk), input: '{"xs":[1,2]}' }), true);
  // Without the import, `{1, 2}` after `not` is a set term, which is a value and so holds.
  assert.equal(holds('not {1, 2}'), false);
});

test('a builtin error inside the negation follows the strict switch', () => {
  const fk = 'import future.keywords.not\n';
  const opts = { ...module('not { count(input.x) = 1 }', fk), input: '{"x":1}' };
  assert.equal(holds('data.t.p', opts), true);
  assert.throws(() => rego({ ...opts, strict: true }), (err) => err.code === 'eval_type_error');
});
