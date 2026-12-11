// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Evaluation").

import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';

function parseNot(p, tok) {
  const inner = p.parseLiteral();
  return { ...inner, negated: true, text: p.text(tok) };
}

function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const it = evalLiteral(inner, env)[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));
