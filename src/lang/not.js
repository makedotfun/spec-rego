// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves").
//
//
// How it is meant to work, per the contracts read in the repository:
// - The parser core hands a literal starting with `not` to this leaf's
//   `literal` syntax entry, with the `not` token already consumed.
// - `not { ... }` / `not (...)` belong to L037-logic-ops, which registers
//   them under the `logic` table's `not` key "for the negation literal to
//   hand over" (src/lang/logic-ops/dispatch.js); that entry decides itself
//   whether the module enables explicit-body negation, and otherwise reads
//   a plain negated term (a set/object term, a parenthesised term).
// - Any other negated expression is one plain expression literal (a term,
//   optionally `=`/`:=` and a second term) with `negated: true`, exactly
//   the shape the parser core's fallback builds today.
// - Evaluation of a negated Expr literal is core/negation.js's intercept
//   (lifting, keyword-import behaviour); importing it here registers that
//   intercept in front of the evaluation core's reduced evalNot, which
//   answers a negated call / `not false` as never holding. The `Not` node
//   entry below makes landedNode('Not') real for the leaves that check it
//   (L029-with-docs) and answers a directly-evaluated negated literal the
//   plain way: it holds, once and binding nothing, exactly when the inner
//   literal has no solution.

import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';
import '../core/negation.js';

function parseNot(p, token) {
  if (p.at('(') || p.at('{')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  const left = tryCommaIn(p, p.parseTerm(0));
  let term = left;
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    term = {
      kind: 'Call',
      text: p.text(token),
      fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [left, p.parseTerm(0)],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
