import assert from 'node:assert/strict';
import test from 'node:test';
import { RegoError, rego } from '../src/index.js';

function evalP(src, query = 'data.test.p', opts = {}) {
  return JSON.parse(rego({ modules: [src], query, ...opts }))[0]?.expressions?.[0]?.value;
}

test('else chain past depth 1 falls through multiple failing branches', () => {
  const src = `
    package test
    p := "first" if { input.x == 1 }
    else := "second" if { input.x == 2 }
    else := "third" if { input.x == 3 }
    else := "fourth"
  `;
  assert.equal(evalP(src, 'data.test.p', { input: '{"x":1}' }), 'first');
  assert.equal(evalP(src, 'data.test.p', { input: '{"x":2}' }), 'second');
  assert.equal(evalP(src, 'data.test.p', { input: '{"x":3}' }), 'third');
  assert.equal(evalP(src, 'data.test.p', { input: '{"x":9}' }), 'fourth');
});

test('falls through when body holds but head value is undefined or builtin fails non-strict', () => {
  const undefHead = `
    package test
    p := data.missing if { true }
    else := 42
  `;
  assert.equal(evalP(undefHead), 42);

  const divZero = `
    package test
    p := 1 / 0 if { true }
    else := 99
  `;
  assert.equal(evalP(divZero), 99);
  assert.throws(
    () => rego({ modules: [divZero], query: 'data.test.p', strict: true }),
    (err) => err instanceof RegoError && err.code === 'eval_builtin_error',
  );
});

test('complete rule conflict reports true else branch line including identical branch text', () => {
  const src = [
    'package test',
    'p := 1 if {',
    '  false',
    '} else := true',
    'p := 2 if {',
    '  false',
    '} else := false',
  ].join('\n');
  assert.throws(
    () => rego({ modules: [src], query: 'data.test.p' }),
    (err) => err instanceof RegoError
      && err.code === 'eval_conflict_error'
      && err.message.includes('true at module-0.rego:4')
      && err.message.includes('false at module-0.rego:7'),
  );
});

test('function else chains handle argument patterns, output arg, conflict lines, and default', () => {
  const src = `
    package test
    default f(_) := "default"
    f(1) := "one" if { false }
    else := "one-else"
    f(x) := "big" if { x > 10 }
    else := "mid" if { x > 5 }
    p := [f(1), f(20), f(7), f(3)]
  `;
  assert.deepEqual(evalP(src), ['one-else', 'big', 'mid', 'default']);

  const outputSrc = `
    package test
    f(x) := x + 1 if { true } else := 99
    p if { f(1, 99) }
  `;
  assert.equal(evalP(outputSrc), true);

  const conflictSrc = [
    'package test',
    'f(_) if { false }',
    'else := true',
    'f(_) if { false }',
    'else := false',
    'p := f(1)',
  ].join('\n');
  assert.throws(
    () => rego({ modules: [conflictSrc], query: 'data.test.p' }),
    (err) => err instanceof RegoError
      && err.code === 'eval_conflict_error'
      && err.message.includes('true at module-0.rego:3')
      && err.message.includes('false at module-0.rego:5'),
  );
});

test('complete else works with default fallback and detects recursive cycle across else', () => {
  const withDefault = `
    package test
    default p := "fallback"
    p := "a" if { false }
    else := "b" if { false }
  `;
  assert.equal(evalP(withDefault), 'fallback');

  const recursive = `
    package test
    p := 1 if { false } else := q if { true }
    q := 2 if { false } else := p if { true }
  `;
  assert.throws(
    () => rego({ modules: [recursive], query: 'data.test.p' }),
    (err) => err instanceof RegoError && err.code === 'rego_recursion_error',
  );

  const fnSelfRec = `
    package test
    f(x) := 1 if { false } else := f(x)
    p := f(1)
  `;
  assert.throws(
    () => rego({ modules: [fnSelfRec], query: 'data.test.p' }),
    (err) => err instanceof RegoError && err.code === 'rego_recursion_error',
  );

  const ruleFnRec = `
    package test
    f(x) := 1 if { false } else := p
    p := f(1)
  `;
  assert.throws(
    () => rego({ modules: [ruleFnRec], query: 'data.test.p' }),
    (err) => err instanceof RegoError && err.code === 'rego_recursion_error',
  );
});

test('non-strict and strict div-by-zero across function heads, bodies, and multi-solution loops', () => {
  const fnDivZeroHead = `
    package test
    f(x) := 1 / 0 if { true } else := 2
    p := f(1)
  `;
  assert.equal(evalP(fnDivZeroHead), 2);
  assert.equal(evalP(fnDivZeroHead, 'data.test.f(1)'), 2);
  assert.throws(
    () => rego({ modules: [fnDivZeroHead], query: 'data.test.p', strict: true }),
    (err) => err instanceof RegoError && err.code === 'eval_builtin_error',
  );

  const fnDivZeroBodyOut = `
    package test
    f(x) := 1 if { _ = 1 / 0 } else := 2
    p if { f(1, 2) }
  `;
  assert.equal(evalP(fnDivZeroBodyOut), true);

  for (const xs of ['[0, 1]', '[1, 0]']) {
    const completeMulti = `
      package test
      p := y if {
        x = ${xs}[_]
        y := 1 / x
      } else := 5
    `;
    assert.equal(evalP(completeMulti), 1);
    assert.throws(
      () => rego({ modules: [completeMulti], query: 'data.test.p', strict: true }),
      (err) => err instanceof RegoError && err.code === 'eval_builtin_error',
    );

    const fnMulti = `
      package test
      f(xs) := y if {
        x = xs[_]
        y := 1 / x
      } else := 5
      p := f(${xs})
    `;
    assert.equal(evalP(fnMulti), 1);
    assert.throws(
      () => rego({ modules: [fnMulti], query: 'data.test.p', strict: true }),
      (err) => err instanceof RegoError && err.code === 'eval_builtin_error',
    );
  }
});

test('constant-head early exit stops before later failing bindings on plain, else, and function rules', () => {
  const plain = 'package test\np if { x = [1, 0][_]; _ = 1 / x }';
  assert.equal(evalP(plain, 'data.test.p', { strict: true }), true);

  const plainFailFirst = 'package test\np if { x = [0, 1][_]; _ = 1 / x }';
  assert.throws(
    () => rego({ modules: [plainFailFirst], query: 'data.test.p', strict: true }),
    (err) => err instanceof RegoError && err.code === 'eval_builtin_error',
  );

  const elseTrue = 'package test\np if { x = [1, 0][_]; _ = 1 / x } else := true';
  assert.equal(evalP(elseTrue, 'data.test.p', { strict: true }), true);

  const elseFalse = 'package test\np if { x = [1, 0][_]; _ = 1 / x } else := false';
  assert.equal(evalP(elseFalse), true);
  assert.throws(
    () => rego({ modules: [elseFalse], query: 'data.test.p', strict: true }),
    (err) => err instanceof RegoError && err.code === 'eval_builtin_error',
  );

  const fnElseTrue = 'package test\nf(xs) if { x = xs[_]; _ = 1 / x } else := true\np := f([1, 0])';
  assert.equal(evalP(fnElseTrue, 'data.test.p', { strict: true }), true);

  const fnElseTrueFailFirst = 'package test\nf(xs) if { x = xs[_]; _ = 1 / x } else := true\np := f([0, 1])';
  assert.throws(
    () => rego({ modules: [fnElseTrueFailFirst], query: 'data.test.p', strict: true }),
    (err) => err instanceof RegoError && err.code === 'eval_builtin_error',
  );
});
