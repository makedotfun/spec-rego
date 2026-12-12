// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Evaluation"). A negated literal holds
// exactly when the literal it negates does not: its term is undefined, or every value it takes is
// `false`, or its explicit body `{ … }` has no way to hold. Nothing the negated literal binds is seen
// outside it, so it answers the env it was given, once, or not at all. An error the inner literal
// raises is raised here too, as OPA does; a builtin error the core already made undefined (not strict)
// simply makes the inner literal not hold.
//
// The core this leaf lands over answers a negated call and `not false` itself, always as not holding,
// so this leaf's evaluator stands in front of it (core/eval.js intercept) and strips `negated` before
// evaluating the rest with evalLiteral.

import { evalBody, evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';

const builtinRef = (name) => ({ kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] });

function parseNot(p, token) {
  if (p.at('{')) {
    p.next();
    const body = p.parseBody('}');
    return { kind: 'Not', text: p.text(token), body, negated: true, with: [] };
  }
  let term = p.parseTerm(0);
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    term = {
      kind: 'Call',
      text: p.text(token),
      fn: builtinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [term, right],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

function* evalNot(literal, env) {
  const inner = literal.kind === 'Not'
    ? evalBody(literal.body, env)
    : evalLiteral({ ...literal, negated: false }, env);
  const it = inner[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));
