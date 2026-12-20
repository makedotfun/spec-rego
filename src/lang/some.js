// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). The declaration itself binds
// nothing: it marks x and y as locals of the body (the locals stage, L012-assign, renames them apart and
// raises OPA's declaration errors), so a later unification binds them and a rule or document of the same name
// is shadowed. `some x in xs` is L024's: this parse reads the first term (a variable for a declaration, any
// pattern for some-in) and hands over to the `some in` entry when `in` follows it or a second term.
//
// A declared variable compared with a term that mentions it, `some foo; foo == input.foos[foo]`, is OPA's
// fixpoint: the ref binds foo by iteration and the comparison then decides. The evaluator core reads a
// call's arguments left to right, so the unbound variable on the left would leave it undefined; the
// intercept below evaluates the mentioning side first and matches the variable against it.

import { walk } from '../core/ast-walk.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX } from '../core/syntax.js';

// Operands bind tighter than `in`, as some-in reads them.
const POWER = INFIX.in.power + 1;

// The literal at the `some` token the parser core consumed.
function parseSome(p, token) {
  const first = p.parseTerm(POWER);
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, first);
  if (p.at(',')) {
    const mark = p.mark();
    p.next();
    const second = p.parseTerm(POWER);
    if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, first, second);
    p.reset(mark);
  }
  const vars = [first];
  while (p.accept(',')) vars.push(p.parseTerm(POWER));
  for (const v of vars) if (v.kind !== 'Var') p.fail('expected variable');
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// A declaration holds once and binds nothing; the binding is the later literals' work.
function* evalSome(_literal, env) {
  yield env;
}

defineNode('Some', evalSome);
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

// Whether `term` mentions the variable `name` outside a comprehension.
function mentions(term, name) {
  let found = false;
  walk([term], (node) => {
    if (node.kind === 'Var' && node.name === name) found = true;
    return !found && node.kind !== 'ArrayCompr' && node.kind !== 'SetCompr' && node.kind !== 'ObjectCompr';
  });
  return found;
}

// `x == term` (or the mirror) with x unbound and mentioned in term: term's values first, x matched against
// each, as OPA's safety stage leaves the expression to be read.
function* evalFixpointEqual(term, env) {
  const [left, right] = term.args;
  const [variable, other] = left.kind === 'Var' ? [left, right] : [right, left];
  for (const [value, e] of evaluate(other, env)) yield* match(variable, value, e);
}

intercept('literal', 'Expr', (literal, env, next) => {
  const term = literal.term;
  const isEqual = term.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === 'equal'
    && term.args.length === 2;
  if (!isEqual) return next();
  const [left, right] = term.args;
  const fixpoint = (a, b) => a.kind === 'Var' && env.lookup(a.name) === undefined && mentions(b, a.name);
  return fixpoint(left, right) || fixpoint(right, left) ? evalFixpointEqual(term, env) : next();
});
