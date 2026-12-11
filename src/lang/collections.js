// L014-collections: Array, object and set terms: `[…]`, `{k: v}`, `{a, b}`, `set()`, any value as a key, their
// elements evaluated (DESIGN.md "Leaves" and "Where OPA v1.23.0 decides").
//
// The core this leaf lands over already parses collection terms as a fallback and evaluates them in source order,
// refusing a set whose elements are composite. OPA does neither: a set's elements may be any value, and a set's
// or object's elements are evaluated in the compare() order of their terms (scalars before refs, refs by path),
// so of equal elements the one that sorts first stands, and an object keeps the first key's spelling with the
// last value. This leaf's parse functions replace the fallback, and its evaluators stand in front of the core's
// (core/eval.js intercept). An array's elements run in source order, as OPA's do.

import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { arrayOf, compare, compareStrings, objectOf, setOf } from '../core/value.js';

// The parse functions. `p` is the parser object of DESIGN.md "The parser"; the opening token is already consumed.
// A `|` after the first element hands over to the comprehension leaf that owns it.

function comprehension(p, kind, first, tok) {
  const fn = syntaxOf('comprehension', kind);
  if (fn === undefined) p.fail('comprehensions are not supported here');
  return fn(p, first, tok);
}

function parseArray(p, tok) {
  if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(tok), items: [] };
  const first = p.parseTerm();
  if (p.accept('|')) return comprehension(p, 'array', first, tok);
  const items = [first];
  while (p.accept(',')) {
    if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(tok), items };
    items.push(p.parseTerm());
  }
  p.expect(']');
  return { kind: 'ArrayTerm', text: p.text(tok), items };
}

function parseObjectRest(p, tok, entries) {
  while (p.accept(',')) {
    if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(tok), entries };
    const key = p.parseTerm();
    p.expect(':');
    entries.push([key, p.parseTerm()]);
  }
  p.expect('}');
  return { kind: 'ObjectTerm', text: p.text(tok), entries };
}

function parseSetRest(p, tok, items) {
  while (p.accept(',')) {
    if (p.accept('}')) return { kind: 'SetTerm', text: p.text(tok), items };
    items.push(p.parseTerm());
  }
  p.expect('}');
  return { kind: 'SetTerm', text: p.text(tok), items };
}

function parseBrace(p, tok) {
  if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(tok), entries: [] };
  const first = p.parseTerm();
  if (p.accept(':')) {
    const firstValue = p.parseTerm();
    if (p.accept('|')) return comprehension(p, 'object', [first, firstValue], tok);
    return parseObjectRest(p, tok, [[first, firstValue]]);
  }
  if (p.accept('|')) return comprehension(p, 'set', first, tok);
  return parseSetRest(p, tok, [first]);
}

function parseEmptySet(p, tok) {
  p.expect('(');
  p.expect(')');
  return { kind: 'SetTerm', text: p.text(tok), items: [] };
}

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseBrace);
defineSyntax('term', 'set()', parseEmptySet);

// The order of terms, OPA's ast.Compare lifted to terms: a ground scalar by its value, then variables, refs,
// calls and the collection terms, each by its parts. It decides only the order a set's or object's elements are
// evaluated in; equal terms keep their source order (the sort is stable).

const RANK = { Scalar: 0, Var: 1, Ref: 2, Call: 3, ArrayTerm: 4, ObjectTerm: 5, SetTerm: 6 };

function compareLists(a, b, each) {
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i++) {
    const order = each(a[i], b[i]);
    if (order !== 0) return order;
  }
  return a.length - b.length;
}

function compareTerms(a, b) {
  const rank = (RANK[a.kind] ?? 7) - (RANK[b.kind] ?? 7);
  if (rank !== 0) return rank;
  switch (a.kind) {
    case 'Scalar': return compare(a.value, b.value);
    case 'Var': return compareStrings(a.name, b.name);
    case 'Ref': return compareTerms(a.head, b.head) || compareLists(a.path, b.path, compareTerms);
    case 'Call': return compareTerms(a.fn, b.fn) || compareLists(a.args, b.args, compareTerms);
    case 'ObjectTerm':
      return compareLists(a.entries, b.entries, (x, y) => compareTerms(x[0], y[0]) || compareTerms(x[1], y[1]));
    case 'ArrayTerm':
    case 'SetTerm': return compareLists(a.items, b.items, compareTerms);
    default: return compareStrings(a.text ?? '', b.text ?? '');
  }
}

// The evaluators: each element term's values in turn, backtracking over the envs they bind. An element that is
// undefined makes the whole term undefined.

function* evalItems(items, env, index, acc) {
  if (index === items.length) {
    yield [acc, env];
    return;
  }
  for (const [value, e] of evaluate(items[index], env)) {
    yield* evalItems(items, e, index + 1, [...acc, value]);
  }
}

function* evalEntries(entries, env, index, acc) {
  if (index === entries.length) {
    yield [acc, env];
    return;
  }
  const [keyTerm, valueTerm] = entries[index];
  for (const [key, e1] of evaluate(keyTerm, env)) {
    for (const [value, e2] of evaluate(valueTerm, e1)) {
      yield* evalEntries(entries, e2, index + 1, [...acc, [key, value]]);
    }
  }
}

function* evalArray(term, env) {
  for (const [values, e] of evalItems(term.items, env, 0, [])) yield [arrayOf(values), e];
}

function* evalSet(term, env) {
  const items = [...term.items].sort(compareTerms);
  for (const [values, e] of evalItems(items, env, 0, [])) yield [setOf(values), e];
}

function* evalObject(term, env) {
  const entries = [...term.entries].sort((x, y) => compareTerms(x[0], y[0]) || compareTerms(x[1], y[1]));
  for (const [pairs, e] of evalEntries(entries, env, 0, [])) yield [objectOf(pairs), e];
}

defineNode('ArrayTerm', evalArray);
defineNode('ObjectTerm', evalObject);
defineNode('SetTerm', evalSet);

intercept('node', 'ArrayTerm', (term, env) => evalArray(term, env));
intercept('node', 'ObjectTerm', (term, env) => evalObject(term, env));
intercept('node', 'SetTerm', (term, env) => evalSet(term, env));
