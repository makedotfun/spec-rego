import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { parseModule, parseQuery } from '../src/parser/parser.js';

test('precedence, references, modifiers and assignments', () => {
  const body = parseQuery('x := 1 + 2 * 3; input.default with input as false');
  assert.equal(body[0].term.fn.head.name, 'assign');
  assert.equal(body[0].term.args[1].args[1].fn.head.name, 'mul');
  assert.equal(body[1].with.length, 1);
  assert.equal(parseQuery('not input.x')[0].negated, true);
  assert.equal(parseQuery('[x | input[x]]')[0].term.kind, 'ArrayCompr');
});
test('all rule kinds, defaults and else', () => {
  const m = parseModule('package a.b\nimport data.x as y\ndefault p := false\np if {} else := true if {}\nf(x) := x\ns contains 1\no[k] := 1\nr[x].z := 2');
  assert.deepEqual(m.rules.map((r) => r.kind), ['complete', 'complete', 'function', 'set', 'object', 'ref']);
  assert.equal(m.rules[1].else.value.value, true);
  assert.equal(m.package.path.length, 2);
});
test('query grammar errors and adjacent literals', () => {
  assert.equal(parseQuery('input input').length, 2);
  for (const source of ['true;', 'input.', '(']) assert.throws(() => parseQuery(source), { code: 'rego_parse_error' });
  assert.throws(() => parseModule('p := 1'), { code: 'rego_parse_error' });
});
test('membership, keyword heads, collections and enabled logic', () => {
  assert.equal(parseQuery('k, v in input')[0].term.args.length, 3);
  assert.equal(parseQuery('[1 == 2]')[0].term.items[0].infix, '==');
  assert.equal(parseQuery('false.foo(1)')[0].term.fn.head.name, 'false');
  const m = parseModule('package t\nimport rego.v2\np if { input.a and input.b }');
  assert.equal(m.rules[0].body[0].kind, 'And');
});
