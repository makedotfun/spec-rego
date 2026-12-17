// L021-not: Negation, `not expr`: undefined as true (DESIGN.md "Leaves"). The parse reads `not` and the expression
// literal that follows it — never another keyword literal (`not not`, `not some`, `not every` are OPA's parse errors)
// and never the trailing `and`/`or` of a logic module (those wrap this literal from outside). The evaluation is the
// core's, in negation.js: what OPA takes out of the expression runs first, outside the negation; the rest holds once
// exactly when it has no solution. Registering the leaf's node also tells the documents' leaves that a negation under
// `with` goes through evalLiteral now (core/landed.js), the route of an OPA body inside its replaced documents.

import '../core/negation.js';
import { notImplemented } from '../core/errors.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';
import { notBodyEnabled } from './logic-ops/parse.js';

const LEAF = 'L021-not';

function parseNot(p, token) {
  const next = p.peek();
  if (next.type === 'keyword' && next.value === 'not') p.fail('unexpected not keyword');
  if (next.type === 'keyword' && next.value === 'some') p.fail("unexpected some keyword: illegal negation of 'some'");
  if (next.type === 'keyword' && next.value === 'every') p.fail("unexpected every keyword: illegal negation of 'every'");
  if ((p.at('(') || p.at('{')) && notBodyEnabled(p)) return syntaxOf('logic', 'not')(p, null, token);
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = { kind: 'Call', text: p.text(token), fn: makeBuiltinRef(fnName), args: [term, right], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// Nothing builds a `Not` term node: OPA's grammar holds negation at the literal, where evalLiteral and the core's
// negation intercept answer it. The registration marks the leaf landed for core/landed.js readers; a stray node of
// the kind is a wiring bug of whatever built it.
const evaluateNot = () => notImplemented(LEAF);

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evaluateNot);
