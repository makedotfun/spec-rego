import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { num } from '../src/core/number.js';
import { builtinOf } from '../src/core/registry.js';
import { arrayOf, equal, objectOf, setOf } from '../src/core/value.js';

const run = (name, ...args) => builtinOf(name).fn(args);

test('set operators and nested folds flow through query evaluation', () => {
  const query = 'a = {1,2} & {2,3}; b = {1,2} | {2,3}; c = intersection({{1,2},{1,3}}); d = union({{1},{3}})';
  assert.deepEqual(JSON.parse(rego({ query }))[0].bindings, { a: [2], b: [1,2,3], c: [1], d: [1,3] });
});

test('the spelling of equal terms follows the selected operand', () => {
  const one = setOf([num('1.0')]);
  const more = setOf([num('1'), 'y']);
  const getText = (name, a, b) => run(name, a, b).values()[0].text;
  assert.equal(getText('and', more, one), '1.0');
  assert.equal(getText('and', setOf([num('1e0')]), one), '1e0');
  assert.equal(getText('or', more, one), '1');
  assert.equal(getText('or', one, more), '1.0');
});

test('empty folds and singletons are defined for both operations', () => {
  for (const name of ['intersection', 'union']) {
    assert.equal(run(name, setOf()).size, 0);
    const entry = setOf([false, null]);
    assert.ok(equal(run(name, setOf([entry])), entry));
  }
});

test('members with composite keys retain structural identity', () => {
  const obj = (s) => objectOf([[arrayOf([num(s)]), false]]);
  const sets = setOf([setOf([obj('2e0'), 'x']), setOf([obj('2'), null]), setOf([obj('2.00')])]);
  assert.ok(equal(run('intersection', sets), setOf([obj('2.0')])));
  assert.ok(equal(run('union', sets), setOf([null, 'x', obj('2')])));
});

test('type errors identify the operation and operand even for an empty argument', () => {
  for (const op of ['and', 'or']) {
    assert.throws(() => run(op, setOf(), []), {
      code: 'eval_type_error', message: op + ': operand 2 must be set but got array',
    });
  }
  for (const op of ['union', 'intersection']) {
    assert.throws(() => run(op, setOf([false, setOf()])), {
      code: 'eval_type_error', message: op + ': operand 1 must be set but got boolean',
    });
  }
});
