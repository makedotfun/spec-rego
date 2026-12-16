// L021-not: Negation: `not expr`, undefined as true. Expected outcomes are OPA
// v1.23.0's: a negation holds when its expression is undefined or false, binds
// nothing, and needs every variable it mentions bound outside it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":true,"b":false,"m":{"k":"v"},"xs":[1,2,3]}';
const run = (query, extra = {}) => rego({ query, input, ...extra });
const rows = (query, extra) => JSON.parse(run(query, extra)).length;
const value = (modules, query = 'data.t.p', extra = {}) => {
  const out = JSON.parse(rego({ modules, query, input, ...extra }));
  return out.length === 0 ? undefined : out[0].expressions[0].value;
};
const rule = (body, extra = '') => [`package t\n${extra}\np if { ${body} }`];

function errorOf(args, code, message) {
  assert.throws(() => rego(args), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('undefined and false hold, every other defined value does not', () => {
  assert.equal(rows('not input.zzz'), 1);
  assert.equal(rows('not input.b'), 1);
  assert.equal(rows('not false'), 1);
  assert.equal(rows('not input.a'), 0);
  assert.equal(rows('not true'), 0);
  assert.equal(rows('not 0'), 0);
  assert.equal(rows('not null'), 0);
  assert.equal(rows('not ""'), 0);
  assert.equal(rows('not []'), 0);
  assert.equal(rows('not input.m.k'), 0);
  assert.equal(rows('not data.zzz.q'), 1);
});

test('a call, a comparison and a unification are negated as expressions', () => {
  assert.equal(rows('not 1 == 2'), 1);
  assert.equal(rows('not 1 == 1'), 0);
  assert.equal(rows('not 1 < 2'), 0);
  assert.equal(value(rule('not f(1) == 2', 'f(x) := x')), true);
  assert.equal(value(rule('not f(1) == 1', 'f(x) := x')), undefined);
  assert.equal(value(rule('not f(9)', 'f(x) := x if { x < 5 }')), true);
  assert.equal(value(rule('not f(1)', 'f(x) := false')), true);
  assert.equal(value(rule('y := 2; not f(1, y)', 'f(x) := x')), true);
  assert.equal(value(rule('y := 1; not f(1, y)', 'f(x) := x')), undefined);
  assert.equal(rows('not 4 in input.xs'), 1);
  assert.equal(rows('not 2 in input.xs'), 0);
  assert.equal(rows('k := 0; v := 9; not k, v in input.xs'), 1);
  assert.equal(rows('k := 0; v := 1; not k, v in input.xs'), 0);
});

test('a ref with a bound variable, over rules and base data', () => {
  const modules = ['package t\nq contains "v"\np if { k := "k"; not q[k] }'];
  assert.equal(value(modules), true);
  assert.equal(value(['package t\nq contains "k"\np if { k := "k"; not q[k] }']), undefined);
  assert.equal(rows('k := "b"; not input[k]'), 1);
  assert.equal(rows('k := "a"; not input[k]'), 0);
  assert.equal(value(['package t\nq := false\np if { not q }']), true);
  assert.equal(value(['package t\nq if { false }\nq := false\np if { not q }']), true);
});

test('the negation binds nothing and leaks no binding', () => {
  assert.equal(run('x := 1; not x = 2; x == 1'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},'
    + '{"text":"not x = 2","value":true},{"text":"x == 1","value":true}]}]');
  assert.equal(value(['package t\np := x if { x := 2; not { x := 1; x == 2 } }']), 2);
});

test('a variable bound later in the body is bound for the negation', () => {
  assert.equal(value(['package t\np := a if { not a = f(1); a = f(2) }\nf(x) := x']), 2);
  const modules = ['package t\np contains x if { not x == 1; x = input.xs[i] }'];
  assert.deepEqual(JSON.parse(rego({ modules, query: 'data.t.p', input }))[0].expressions[0].value, [2, 3]);
  assert.equal(rows('not input.m[k]; k = "zz"'), 1);
  assert.equal(rows('not input.m[k]; k = "k"'), 0);
});

test('a variable nothing outside binds is unsafe', () => {
  errorOf({ query: 'not x' }, 'rego_unsafe_var_error', 'var x is unsafe');
  errorOf({ query: 'not x = 1' }, 'rego_unsafe_var_error', 'var x is unsafe');
  errorOf({ query: 'not input.m[k]' }, 'rego_unsafe_var_error', 'var k is unsafe');
  errorOf({ query: 'not x = 1; x = y' }, 'rego_unsafe_var_error', 'var x is unsafe');
  errorOf({ query: 'not x == 1; x := 2' }, 'rego_unsafe_var_error', 'var x is unsafe');
  errorOf({ query: 'not count(input.xs, n)' }, 'rego_unsafe_var_error', 'var n is unsafe');
  errorOf({ modules: rule('not { x == 1 }'), query: 'data.t.p' }, 'rego_unsafe_var_error', 'var x is unsafe');
  errorOf({ modules: rule('not { x = 1 or x == 2 }'), query: 'data.t.p' }, 'rego_unsafe_var_error', 'var x is unsafe');
  // A plain reference before the declaration is the declarations error, not
  // safety's, even beside a negated reference to the same name.
  errorOf({ query: 'x == 1; not x == 2; x := 3' }, 'rego_compile_error', 'var x referenced above');
  const twoRules = ['package t\np if { x == 1; x := 2 }\nq if { not x == 1; x := 2 }'];
  errorOf({ modules: twoRules, query: 'data.t.p' }, 'rego_compile_error', 'var x referenced above');
});

test('an assignment inside a negation cannot be compiled', () => {
  errorOf({ query: 'x := 1; not y := x' }, 'rego_compile_error', 'cannot assign vars inside negated expression');
  errorOf({ query: 'not (x := 1)' }, 'rego_compile_error', 'cannot assign vars inside negated expression');
});

test('an explicit body, and a parenthesised one', () => {
  assert.equal(rows('not { input.a; input.b }'), 1);
  assert.equal(rows('not { input.a; input.a }'), 0);
  assert.equal(rows('not { input.a and input.b }'), 1);
  assert.equal(rows('not { input.b or input.a }'), 0);
  assert.equal(rows('not { input.b or input.zzz }'), 1);
  assert.equal(rows('not (input.a or input.b)'), 0);
  assert.equal(rows('not (input.b and input.a)'), 1);
  assert.equal(rows('not (input.a; input.b)'), 1);
  assert.equal(rows('not { x = input.m.k; x == "w" }'), 1);
  assert.equal(rows('not { x := 1; x == 2 }'), 1);
  assert.equal(rows('not { not input.a }'), 1);
  assert.equal(rows('not { not input.b }'), 0);
  assert.equal(rows('not {}'), 0);
  assert.equal(rows('not (input.b) == true'), 1);
});

test('a builtin error is undefined when not strict, the error when strict', () => {
  // A nested call is taken out of the negation and evaluated outside it (OPA's
  // RewriteExprTerms, the landed core negation), so its error leaves the whole
  // literal undefined rather than making the negation hold.
  assert.equal(rows('not 1 / 0 == 1'), 0);
  assert.equal(rows('not rem(1, 0) == 1'), 0);
  errorOf({ query: 'not 1 / 0 == 1', strict: true }, 'eval_builtin_error', 'div: divide by zero');
  const modules = ['package t\nq := 1 / 0\np if { not q == 1 }'];
  assert.equal(value(modules), true);
  errorOf({ modules, query: 'data.t.p', strict: true }, 'eval_builtin_error', 'div: divide by zero');
  const fn = ['package t\nf(x) := 1 / 0\np if { not f(1) == 1 }'];
  assert.equal(value(fn), undefined);
  errorOf({ modules: fn, query: 'data.t.p', strict: true }, 'eval_builtin_error', 'div: divide by zero');
});

test('a conflict inside a negation stops the query', () => {
  const modules = ['package t\nq := 1\nq := 2\np if { not q == 3 }'];
  assert.throws(() => rego({ modules, query: 'data.t.p' }),
    (err) => err.code === 'eval_conflict_error' && err.message.includes('produced conflicting values'));
});

test('with modifiers apply to the negated expression', () => {
  assert.equal(rows('not input.a with input as {"a":false}'), 1);
  assert.equal(rows('not { input.a } with input as {"a":false}'), 1);
  assert.equal(rows('not input.b with input as {"b":true}'), 0);
});

test('a keyword before a dot is a name, not a negation', () => {
  assert.equal(value(['package t\nnot.foo := 1\np if { not.foo == 1; not not.foo == 2 }']), true);
  assert.equal(value(['package t\nnot.foo(x) := x\np if { not.foo(1) == 1 }']), true);
  assert.equal(value(['package t\ntrue.foo := 3\np if { not true.foo == 4 }']), true);
  assert.equal(rows('not input.not', { input: '{"not":false}' }), 1);
});

test('what is not a negation is a parse error', () => {
  for (const query of ['not not input.a', 'not some x', 'not {1, 2}', 'not { input.a; }']) {
    assert.throws(() => rego({ query, input }), (err) => err.code === 'rego_parse_error', query);
  }
});
