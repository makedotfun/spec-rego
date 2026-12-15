// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and
// "Evaluation"). A negated literal holds exactly when its expression has no
// solution under the bindings around it. The terms OPA takes out of that
// expression are evaluated first, outside the negation, by the shared
// evaluator in core/negation.js; this leaf registers that evaluator as the
// `Not` node and reads the literal itself.
//
// The expression is an ordinary body expression: a term (a comma form of
// `in` included), optionally followed by `=` or `:=` and a second term.
// Keeping `:=` in the AST lets the locals stage give OPA's compile error for
// an assignment inside a negated expression, rather than turning it into a
// parse error here. A `not` before braces or parentheses is handed to the
// logic table's `not` entry when one is registered: in a module that enables
// the keyword it reads an explicit body or a group, and everywhere else it
// keeps the plain reading of a negated set, object or parenthesised term.

import { evalNot } from '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

function parseNot(p, token) {
  if (p.at('{') || p.at('(')) {
    const grouped = syntaxOf('logic', 'not');
    if (grouped !== undefined) return grouped(p, null, token);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    term = {
      kind: 'Call',
      text: p.text(token),
      fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [term, p.parseTerm(0)],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
