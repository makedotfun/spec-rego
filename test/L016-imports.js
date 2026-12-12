// L016-imports: `import data.…` / `import input.…`, with and without `as`, the no-op imports, their errors
// (DESIGN.md "Compile stages"). Expected outcomes are OPA v1.23.0's, checked against the binary: the malformed
// imports are its parser's `rego_parse_error`s, a name imported twice its compiler's `rego_compile_error`.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":{"b":2},"q":7,"arr":[10,20],"x":1}';
const data = '{"u":{"q":5,"v":6,"arr":[10,20],"if":11,"v1":12},"v":{"q":8,"r":10},"count":4}';

// The value of `data.t.p` under one module (or several), or undefined when the query is.
function value(modules, query = 'data.t.p') {
  const rows = JSON.parse(rego({ modules: Array.isArray(modules) ? modules : [modules], query, input, data }));
  return rows.length === 0 ? undefined : rows[0].expressions[0].value;
}

function importError(modules, code, message) {
  assert.throws(() => value(modules), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}
const parseError = (modules, message) => importError(modules, 'rego_parse_error', message);
const compileError = (modules, message) => importError(modules, 'rego_compile_error', message);

test('import input.… resolves the alias to its ref', () => {
  assert.equal(value('package t\nimport input.a\np := a.b'), 2);
  assert.equal(value('package t\nimport input.a as b\np := b.b'), 2);
  assert.equal(value('package t\nimport input.q\np := q'), 7);
  assert.equal(value('package t\nimport input as inp\np := inp.q'), 7);
  assert.equal(value('package t\nimport input["q"]\np := q'), 7);
  assert.equal(value('package t\nimport input.a\np := a[k]'), 2);
  assert.equal(value('package t\nimport input.q\np := count([q, q])'), 2);
  assert.equal(value('package t\nimport input.q\np := {q: 1}')['7'], 1);
  assert.equal(value('package t\np := q\nimport input.q'), 7); // an import after a rule still binds
});

test('import data.… keeps resolving, keyword segments included', () => {
  assert.equal(value('package t\nimport data.u.q\np := q'), 5);
  assert.equal(value('package t\nimport data.u["q"]\np := q'), 5);
  assert.equal(value('package t\nimport data.u.if as x\np := x'), 11);
  assert.equal(value('package t\nimport data as d\np := d.u.q'), 5);
  assert.equal(value('package t\nimport data.u.q as count\np := count'), 5); // an alias may shadow a builtin
  assert.equal(value('package t\nimport data.count\np := count'), 4);
});

test('an import shadows a same-package rule; the rule still stands', () => {
  const mod = 'package t\nimport input.q\nq := 1\np := q';
  assert.equal(value(mod), 7);
  assert.equal(value(mod, 'data.t.q'), 1);
});

test('a declared local shadows the import for its whole body', () => {
  assert.equal(value('package t\nimport input.q\np if { q := 1; q == 1 }'), true);
  assert.equal(value('package t\nimport input.q\np if { [q] := [1]; q == 1 }'), true);
  assert.equal(value('package t\nimport input.q\np if { some q; q = 1 }'), true);
  assert.equal(value('package t\nimport input.q\np if { some q in [1, 2]; q == 2 }'), true);
  assert.equal(value('package t\nimport input.q\nf(q) := q\np := f(3)'), 3);
  assert.equal(value('package t\nimport input.arr\np if { some v in arr; v == 10 }'), true);
});

test('the alias in heads, else chains and with modifiers', () => {
  assert.deepEqual(value('package t\nimport input.q\np[q] := 1'), { 7: 1 });
  assert.deepEqual(value('package t\nimport input.q\np contains q if { q == 7 }'), [7]);
  assert.equal(value('package t\nimport input.q\np := 1 if { false } else := q if { q == 7 }'), 7);
  assert.equal(value('package t\nimport input.a\np if { input.a.b == 99 with a as {"b": 99} }'), true);
  assert.equal(value('package t\nimport input.q\np if { input.x == 7 with input.x as q }'), true);
});

test('the no-op imports', () => {
  for (const imp of ['rego.v1', 'rego.v2', 'future.keywords', 'future.keywords.in', 'future.keywords.every',
    'future.keywords.if', 'future.keywords.contains', 'future.keywords.not', 'future.keywords.and',
    'future.keywords.or', 'future.keywords.in.extra']) {
    assert.equal(value(`package t\nimport ${imp}\np := 1`), 1, imp);
  }
  assert.equal(value('package t\nimport future.keywords.in\nimport rego.v1\np := 1'), 1);
  assert.equal(value('package t\nimport input.q\np := 1'), 1); // unused is not an error (no --strict here)
});

test('a name imported twice is a compile error naming the first import', () => {
  compileError('package t\nimport data.u.q\nimport data.v.q\np := q', 'import must not shadow import data.u.q');
  compileError('package t\nimport data.u.q as x\nimport data.v.r as x\np := x', 'import must not shadow import data.u.q as x');
  compileError('package t\nimport input.q\nimport data.u.q\np := q', 'import must not shadow import input.q');
  compileError('package t\nimport rego.v1\nimport rego.v1\np := 1', 'import must not shadow import rego.v1');
  compileError('package t\nimport rego.v1\nimport data.u.v1\np := v1', 'import must not shadow import rego.v1');
  compileError('package t\nimport future.keywords.in\nimport future.keywords.in\np := 1',
    'import must not shadow import future.keywords["in"]');
  compileError('package t\nimport data\nimport data.data\np := 1', 'import must not shadow import data');
  // An alias of `_` binds nothing and clashes with nothing.
  assert.equal(value('package t\nimport data.u.q as _\nimport data.v.r as _\np := 1'), 1);
  assert.equal(value('package t\nimport data.u.q as _\nimport data.u._\np := 1'), 1);
  // The same name in two modules is fine.
  assert.equal(value(['package t\nimport data.u.q\np := q', 'package t\nimport data.v.q\nr := q']), 5);
});

test('every clash is reported, in OPA order', () => {
  assert.throws(
    () => value('package t\nimport data.u.q\nimport data.v.q\nimport input.q\np := 1'),
    (err) => {
      assert.deepEqual(err.errors.map((e) => e.message), [
        'import must not shadow import data.u.q',
        'import must not shadow import data.u.q',
      ]);
      return true;
    },
  );
});

test('malformed imports are parse errors, before any compile error', () => {
  parseError('package t\nimport rego.v3\np := 1', 'invalid import `rego.v3`, must be one of: `rego.v1`, `rego.v2`');
  parseError('package t\nimport rego\np := 1', 'invalid import `rego`, must be one of: `rego.v1`, `rego.v2`');
  parseError('package t\nimport rego.v1 as x\np := 1', '`rego` imports cannot be aliased');
  parseError('package t\nimport future.keywords.bogus\np := 1',
    'unexpected keyword, must be one of [and contains every if in not or]');
  parseError('package t\nimport future\np := 1', 'invalid import, must be `future.keywords`');
  parseError('package t\nimport future.foo as x\np := 1', 'invalid import, must be `future.keywords`');
  parseError('package t\nimport future.keywords.in as x\np := 1', '`future` imports cannot be aliased');
  parseError('package t\nimport data.u.q as data\np := 1',
    'unexpected import alias, must not be a reserved name, got: data');
  parseError('package t\nimport data.u.q as input\np := 1',
    'unexpected import alias, must not be a reserved name, got: input');
  parseError('package t\nimport data.u.if\np := 1',
    'unexpected import path, must not end with a keyword, got: if (hint: import a different path or use an alias)');
  parseError('package t\nimport data.u["if"]\np := 1',
    'unexpected import path, must not end with a keyword, got: if (hint: import a different path or use an alias)');
  parseError('package t\nimport data.u[0]\np := 1', 'unexpected number token: expecting string');
  parseError('package t\nimport data.u[x]\np := 1', 'unexpected var token: expecting string');
  parseError('package t\nimport input[true]\np := 1', 'unexpected boolean token: expecting string');
  // A parse refusal in any module stands before a duplicate import in an earlier one.
  parseError(['package t\nimport data.u.q\nimport data.v.q\np := q', 'package s\nimport rego.v3\nr := 1'],
    'invalid import `rego.v3`, must be one of: `rego.v1`, `rego.v2`');
});
