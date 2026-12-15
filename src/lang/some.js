// L022-some: `some x, y`: declared locals and their scope. Its row is in DESIGN.md "Leaves".
//
// A `some` declaration introduces fresh local variables for the rest of the body (and the rule head that
// reads them): they shadow nothing that may be assigned again -- `some x; x := 1` is OPA's compile error
// `var x declared above`, and an unused declared variable is `declared var x unused`. Those checks, and the
// renaming that keeps a declared local apart from every other name, are the `locals` stage's (L012-assign,
// whose stage already reads Some literals); what this leaf owns is the syntax and the evaluation, and the
// evaluation binds nothing: the variables take their values from the literals after the declaration, by
// unification or by a ref that iterates over them.
//
// The parser core's fallback reads `some` while this leaf is a stub, including the `some x in xs` form that
// is L024-some-in's. This module registers the syntax itself and keeps that reading whole, so `some … in`
// keeps working until its own leaf lands over it: `some x in xs` and `some k, v in xs` read as SomeIn, a
// plain list of variables as Some. A declaration's variables are plain identifiers; anything else is the
// parser's `expected variable` error.

import { defineNode, defineSyntax } from '../core/registry.js';

function parseVar(p) {
  const tok = p.peek();
  if (tok.type !== 'ident') p.fail('expected variable');
  p.next();
  return { kind: 'Var', name: tok.value, text: tok.text };
}

function parseSome(p, start) {
  const first = parseVar(p);
  if (p.accept('in')) {
    const domain = p.parseTerm(0);
    return { kind: 'SomeIn', text: p.text(start), key: null, value: first, domain, negated: false, with: [] };
  }
  if (p.at(',')) {
    const mark = p.mark();
    p.next();
    const second = parseVar(p);
    if (p.accept('in')) {
      const domain = p.parseTerm(0);
      return { kind: 'SomeIn', text: p.text(start), key: first, value: second, domain, negated: false, with: [] };
    }
    p.reset(mark);
    const vars = [first];
    while (p.accept(',')) vars.push(parseVar(p));
    return { kind: 'Some', text: p.text(start), vars, negated: false, with: [] };
  }
  return { kind: 'Some', text: p.text(start), vars: [first], negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', (literal, env) => [env]);
