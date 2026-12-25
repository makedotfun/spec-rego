// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds once,
// binding nothing from inside it, exactly when the expression has no solution under the bindings
// around it; what OPA's compiler takes out of the expression is evaluated outside first, so an
// undefined part there leaves the literal undefined rather than holding (core/negation.js, which
// this leaf brings in). A `not { … }` or `not (…)` is the logic leaf's explicit body or group
// where the module enables it, handed over through the registry; everywhere else the braces or
// parentheses read as the plain term they are, negated.

import { evalLiteral } from '../core/eval.js';
import '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// One plain expression after the `not`, as the parser core reads a literal: a term (with the
// comma form of `in`), then `=` or `:=` and a second term.
function parseNot(p, token) {
  if (p.at('{') || p.at('(')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  const left = tryCommaIn(p, p.parseTerm(0));
  let term = left;
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
    term = { kind: 'Call', text: p.text(token), fn, args: [left, p.parseTerm(0)], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// The negated literal as a node: the `Not` entry of the registry, whose presence is what tells
// the `with` leaves this leaf has landed. Evaluation itself is evalLiteral's `Not` path.
function evalNot(literal, env) {
  return evalLiteral({ ...literal, negated: true, with: literal.with ?? [] }, env);
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
