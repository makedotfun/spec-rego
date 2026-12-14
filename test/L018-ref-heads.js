// L018-ref-heads: general ref heads (DESIGN.md "Rules and documents").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });

test('a variable segment builds a partial object', () => {
  assert.equal(
    run(['package test\np[q].r:=1 if q:="a"\np[q].r:=2 if q:="b"'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":{"a":{"r":1},"b":{"r":2}}}]}]',
  );
  assert.equal(
    run(['package test\np[q].r:=1 if q:="a"'], 'data.test.p[x].r'),
    '[{"bindings":{"x":"a"},"expressions":[{"text":"data.test.p[x].r","value":1}]}]',
  );
});

test('contains under a ref head builds a set leaf', () => {
  assert.equal(
    run(['package test\np[q].r contains 2 if q:="a"\np[q].r contains 1 if q:="a"'], 'data.test.p.a.r'),
    '[{"expressions":[{"text":"data.test.p.a.r","value":[1,2]}]}]',
  );
  assert.equal(
    run(['package test\na.b contains 1\na.b contains 2'], 'data.test.a'),
    '[{"expressions":[{"text":"data.test.a","value":{"b":[1,2]}}]}]',
  );
});

test('a direct lookup does not see a sibling branch conflict', () => {
  assert.equal(
    run(['package test\np[q].r.s:=i if q:=["a","b","b"][i]'], 'data.test.p.a'),
    '[{"expressions":[{"text":"data.test.p.a","value":{"r":{"s":0}}}]}]',
  );
  assert.throws(
    () => run(['package test\np[q].r.s:=i if q:=["a","b","b"][i]'], 'data.test.p'),
    (err) => err.name === 'RegoError' && err.code === 'eval_conflict_error'
      && err.message === 'object keys must be unique',
  );
});

test('an else branch under a ref head is pruned, as a default is', () => {
  assert.equal(
    run(['package test\np[q].s:=1 if q:="a"\np.a.r:=1 if {false} else :=2'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":{"a":{"s":1}}}]}]',
  );
});

test('segments of every type, and an undefined body', () => {
  const rows = JSON.parse(run(
    ['package test\np[q].r:=1 if q:=[1,{"k":2}]\np[q].r:=2 if { q:="a"; false }'],
    'data.test.p',
  ));
  assert.deepEqual(rows[0].expressions[0].value, { '[1,{"k":2}]': { r: 1 } });
});
