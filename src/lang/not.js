// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds
// once, binding nothing of its own, exactly when its expression has no solution under the
// bindings around it: a false, undefined or failing expression makes it hold, a holding one
// makes it fail. What OPA takes out of the expression is evaluated first, outside, binding
// the variables of its refs in the body around the negation (core/negation.js, which stands
// in front of the core's own answer); in a module that imports the keyword
// (`future.keywords.not`, all of `future.keywords`, `rego.v2`) all of it is evaluated
// inside instead, so an undefined part makes it hold. Assigning inside a negation, and a
// variable only the negation could bind, are the compile stages' errors.
//
// `not { … }` and `not (…)` in such a module are an explicit or grouped body (L037-logic-ops
// registers them under the `logic` table's `not` key for this entry to hand over); every
// other `not` reads one expression literal, `=` and `:=` included, and negates it.

import '../core/negation.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

function parseNot(p, token) {
  if (p.at('{') || p.at('(')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) {
      const mark = p.mark();
      try {
        return logicNot(p, null, token);
      } catch (err) {
        if (err?.code !== 'rego_parse_error') throw err;
        p.reset(mark);
      }
    }
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = { kind: 'Call', text: p.text(token), fn: makeBuiltinRef(fnName), args: [term, p.parseTerm(0)], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// The negated literal holds once, with the env around it, when its positive form has no
// solution there. The core's negation intercept stands in front of this for the lifting
// OPA does; this is the plain reading under it.
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
