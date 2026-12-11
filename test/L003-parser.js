// L003-parser: parseModule and parseQuery. A module is {package, imports, rules, logic, comments}; a query is its
// body of literals. Rule kinds come from the head form; `if` is required before a body; a bare ref is a parse error.

import { strict as assert } from 'node:assert';
import '../src/modules.js';
import { parseModule, parseQuery } from '../src/parser/parser.js';

// A package and imports, with `logic` from the future-keywords imports.
{
  const m = parseModule('package a.b\nimport future.keywords.and\nimport data.x as y\np := 1', 0);
  assert.equal(m.package.path[0].value, 'a');
  assert.equal(m.package.path[1].value, 'b');
  assert.equal(m.imports.length, 2);
  assert.equal(m.imports[1].alias, 'y');
  assert.equal(m.logic.has('and'), true);
  assert.equal(m.logic.has('or'), false);
  assert.equal(m.rules.length, 1);
}
{
  const m = parseModule('package test\nimport rego.v2\np := 1', 0);
  assert.equal(m.logic.has('and'), true);
  assert.equal(m.logic.has('or'), true);
}
{
  const m = parseModule('package test\nimport future.keywords\np := 1', 0);
  assert.equal(m.logic.has('and'), false);
  assert.equal(m.logic.has('or'), false);
}

// Rule kinds: a value is `complete`, `contains` is `set`, a non-ground last segment is `object`, args are `function`.
{
  const m = parseModule('package test\np := 1\nq contains 2\nr[x] := 3\nf(x) := x', 0);
  assert.deepEqual(m.rules.map((r) => r.kind), ['complete', 'set', 'object', 'function']);
  assert.equal(m.rules[0].value.value.text, '1');
  assert.equal(m.rules[1].key.value.text, '2');
  assert.equal(m.rules[3].args.length, 1);
}

// A rule with a body needs `if`; a body-less rule needs a value, `contains`, or args; a bare ref is a parse error.
assert.throws(() => parseModule('package test\np { input.a }', 0), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => parseModule('package test\np', 0), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => parseModule('package test\np.q', 0), (e) => e.errors[0].code === 'rego_parse_error');
{
  const m = parseModule('package test\np if { input.a }\nq := 1\nr contains 2\nf(x)', 0);
  assert.equal(m.rules.length, 4);
  assert.equal(m.rules[0].body.length, 1);
  assert.equal(m.rules[3].kind, 'function');
  assert.equal(m.rules[3].value, null);
}

// `else` chains hang off the main rule, each an else Rule with the same ref and kind.
{
  const m = parseModule('package test\np := 1 if { input.a } else := 2 if { input.b } else := 3', 0);
  assert.equal(m.rules.length, 1);
  assert.equal(m.rules[0].else.value.value.text, '2');
  assert.equal(m.rules[0].else.else.value.value.text, '3');
}
assert.throws(() => parseModule('package test\np := 1 else := 2', 0), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => parseModule('package test\np := 1 if { input.a } else := 2 else := 3', 0), (e) => e.errors[0].code === 'rego_parse_error');

// `default` rules and a single-literal body without braces.
{
  const m = parseModule('package test\ndefault p := 5\nq if input.a', 0);
  assert.equal(m.rules[0].default, true);
  assert.equal(m.rules[0].value.value.text, '5');
  assert.equal(m.rules[1].body.length, 1);
}

// A query's literals need no separator; a trailing `;` is a parse error; `1.` is a parse error.
{
  const q = parseQuery('input.a input.b');
  assert.equal(q.length, 2);
  assert.equal(q[0].term.text, 'input.a');
  const q2 = parseQuery('input.a; input.b');
  assert.equal(q2.length, 2);
  const q3 = parseQuery('input.a\ninput.b');
  assert.equal(q3.length, 2);
}
assert.throws(() => parseQuery('input.a;'), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => parseQuery(';'), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => parseQuery('1.'), (e) => e.errors[0].code === 'rego_parse_error');
assert.equal(parseQuery('').length, 0);
assert.equal(parseQuery('# only a comment').length, 0);

// Precedence: `*` binds tighter than `+`, relations tighter than `|`; a `-` continues on the next line.
{
  const q = parseQuery('1 + 2 * 3');
  assert.equal(q[0].term.kind, 'Call');
  assert.equal(q[0].term.args[1].kind, 'Call');
  const q2 = parseQuery('input.a\n- input.b');
  assert.equal(q2.length, 1);
  assert.equal(q2[0].term.kind, 'Call');
}

// A ref suffix continues only with no whitespace: `input.a[1]` is one ref; `input.a [1]` is two literals, and
// the second (`[1]`, an array term) is another leaf's, so G01 answers not-implemented for it.
{
  const q2 = parseQuery('input.a[1]');
  assert.equal(q2.length, 1);
  assert.equal(q2[0].term.kind, 'Ref');
  assert.equal(q2[0].term.path.length, 2);
}
assert.throws(() => parseQuery('input.a [1]'), (e) => e.errors[0].code === 'spec_rego_not_implemented');

// After `.` a keyword is a field name; a keyword followed by `(` is a function name.
{
  const q = parseQuery('data.foo.if.bar');
  assert.equal(q[0].term.path[1].value, 'if');
  const q2 = parseQuery('contains("abc", "z")');
  assert.equal(q2[0].term.kind, 'Call');
  assert.equal(q2[0].term.fn.head.name, 'contains');
}

// A keyword is a head name when a ref suffix follows it adjacently (`as.foo`, `default.foo`, `else.foo`,
// `false.foo`, `if.foo`, `with.foo`); a bare keyword is not a head. `default`/`else` are markers only when no
// suffix follows them.
{
  const m = parseModule('package test\nas.foo := 1\ndefault.foo := 2\nelse.foo := 3\nfalse.foo := 4', 0);
  assert.equal(m.rules.length, 4);
  assert.equal(m.rules[0].default, false);
  assert.equal(m.rules[1].default, false);
  assert.equal(m.rules[2].default, false);
  assert.equal(m.rules[3].default, false);
}
{
  const m = parseModule('package test\ndefault p := 5', 0);
  assert.equal(m.rules[0].default, true);
}
assert.throws(() => parseModule('package test\np := 1 else := 2', 0), (e) => e.errors[0].code === 'rego_parse_error');
{
  // `if.foo` as the next rule's head is not the previous rule's body `if`.
  const m = parseModule('package test\np := 1\nif.foo := 2', 0);
  assert.equal(m.rules.length, 2);
  assert.equal(m.rules[1].ref.path[0].value, 'foo');
}
{
  // A keyword in a package ref, and `false`/`true`/`null` as a ref head (a Var of that name, not the boolean).
  const m = parseModule('package foo.as.bar\nbaz := 42', 0);
  assert.equal(m.package.path[1].value, 'as');
  const q = parseQuery('false.foo == 1');
  assert.equal(q[0].term.kind, 'Call');
  const q2 = parseQuery('false');
  assert.equal(q2[0].term.kind, 'Scalar');
  assert.equal(q2[0].term.value, false);
}

// Each `_` gets its own name, and `=`/`:=` build a Call of `eq`/`assign`.
{
  const q = parseQuery('_ = _');
  assert.notEqual(q[0].term.args[0].name, q[0].term.args[1].name);
  assert.equal(q[0].term.args[0].name.startsWith('_$'), true);
  const q2 = parseQuery('x := 1');
  assert.equal(q2[0].term.fn.head.name, 'assign');
}
