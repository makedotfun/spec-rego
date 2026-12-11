// L014-collections: Array, object and set terms: `[…]`, `{k: v}`, `{a, b}`, `set()`, any value as a key, their
// elements evaluated (DESIGN.md "The parser", "Evaluation", "Where OPA v1.23.0 decides").

import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { arrayOf, compare, objectOf, setOf } from '../core/value.js';

function comprehension(p, kind, first, tok) {
  const fn = syntaxOf('comprehension', kind);
  if (fn === undefined) p.fail('comprehensions are not supported here');
  return fn(p, first, tok);
}

function parseArray(p, tok) {
  if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(tok), items: [] };
  const first = p.parseTerm(0);
  if (p.accept('|')) return comprehension(p, 'array', first, tok);
  const items = [first];
  while (p.accept(',')) {
    if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(tok), items };
    items.push(p.parseTerm(0));
  }
  p.expect(']');
  return { kind: 'ArrayTerm', text: p.text(tok), items };
}

function parseObjectRest(p, tok, entries) {
  while (p.accept(',')) {
    if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(tok), entries };
    const key = p.parseTerm(0);
    p.expect(':');
    entries.push([key, p.parseTerm(0)]);
  }
  p.expect('}');
  return { kind: 'ObjectTerm', text: p.text(tok), entries };
}

function parseSetRest(p, tok, items) {
  while (p.accept(',')) {
    if (p.accept('}')) return { kind: 'SetTerm', text: p.text(tok), items };
    items.push(p.parseTerm(0));
  }
  p.expect('}');
  return { kind: 'SetTerm', text: p.text(tok), items };
}

function parseBrace(p, tok) {
  if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(tok), entries: [] };
  const first = p.parseTerm(0);
  if (p.accept(':')) {
    const firstValue = p.parseTerm(0);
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

// The order set and object elements evaluate in: compare() order of the terms. A ground term sorts by its
// value; scalars before refs, refs by their path, then variables, calls and collections by their text.
function groundValue(term) {
  if (term.kind === 'Scalar') return term.value;
  if (term.kind === 'ArrayTerm') {
    const items = term.items.map(groundValue);
    return items.includes(undefined) ? undefined : arrayOf(items);
  }
  if (term.kind === 'ObjectTerm') {
    const pairs = term.entries.map(([k, v]) => [groundValue(k), groundValue(v)]);
    return pairs.some(([k, v]) => k === undefined || v === undefined) ? undefined : objectOf(pairs);
  }
  if (term.kind === 'SetTerm') {
    const items = term.items.map(groundValue);
    return items.includes(undefined) ? undefined : setOf(items);
  }
  return undefined;
}

function termRank(term) {
  if (term.kind === 'Scalar') return 0;
  if (term.kind === 'Ref') return 1;
  if (term.kind === 'Var') return 2;
  if (term.kind === 'Call') return 3;
  return 4;
}

function compareTerms(a, b) {
  const ga = groundValue(a);
  const gb = groundValue(b);
  if (ga !== undefined && gb !== undefined) return compare(ga, gb);
  const rank = termRank(a) - termRank(b);
  if (rank !== 0) return rank;
  if (a.text < b.text) return -1;
  return a.text > b.text ? 1 : 0;
}

function* evalTerms(terms, env, index, acc) {
  if (index === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [value, next] of evaluate(terms[index], env)) {
    yield* evalTerms(terms, next, index + 1, [...acc, value]);
  }
}

function* evalArray(term, env) {
  for (const [values, next] of evalTerms(term.items, env, 0, [])) yield [arrayOf(values), next];
}

function* evalSet(term, env) {
  const items = [...term.items].sort(compareTerms);
  for (const [values, next] of evalTerms(items, env, 0, [])) yield [setOf(values), next];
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

function* evalObject(term, env) {
  const entries = [...term.entries].sort((a, b) => compareTerms(a[0], b[0]));
  for (const [pairs, next] of evalEntries(entries, env, 0, [])) yield [objectOf(pairs), next];
}

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseBrace);
defineSyntax('term', 'set()', parseEmptySet);
defineNode('ArrayTerm', evalArray);
defineNode('ObjectTerm', evalObject);
defineNode('SetTerm', evalSet);
intercept('node', 'ArrayTerm', (term, env) => evalArray(term, env));
intercept('node', 'ObjectTerm', (term, env) => evalObject(term, env));
intercept('node', 'SetTerm', (term, env) => evalSet(term, env));
