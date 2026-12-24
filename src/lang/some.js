// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). A `some`
// literal declares its variables local to the body it stands in: they shadow any outer
// variable, import or rule of the same name, and the locals and declarations stages
// (L012-assign, L032-declarations) judge the declaration itself — a name declared twice,
// assigned above, or never used is their error, in OPA's words. The declaration binds
// nothing: the variables take their values from the rest of the body, by unification or
// by iteration over a ref that names them, in whatever order the body is written.
//
// The same keyword opens `some x in xs` (L024-some-in), whose key and value are terms,
// not only variables (`some [a, b] in pairs`, `some "foo", x in obj`). This parser reads
// the first term, and a second after a comma, each tighter than `in` itself; when `in`
// follows, the terms are handed to the `some in` entry, and only when it does not are
// they a declaration, whose terms must then be variables alone.

import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { compare, equal } from '../core/value.js';

function parseSome(p, token) {
  const first = p.parseTerm(11);
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, first, undefined);
  const vars = [first];
  if (p.accept(',')) {
    const second = p.parseTerm(11);
    if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, first, second);
    vars.push(second);
    while (p.accept(',')) vars.push(p.parseTerm(11));
  }
  for (const v of vars) {
    if (v.kind !== 'Var') p.fail('expected variable');
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

function* evalSome(literal, env) {
  yield env;
}

defineNode('Some', evalSome);

// A declared variable compared against a term that names it inside a ref —
// `some foo; foo == input.foos[foo]` — is bound by iterating that ref, as OPA's safety
// reordering binds it, whichever side of the comparison it is written on. The core
// evaluates a call's arguments left to right, so an unbound variable on the left would
// answer nothing before the ref is ever read; here the other side is evaluated first
// and the comparison made under each env it binds. A comparison whose variable is
// already bound, or that no ref binds, is left to the core untouched.
const COMPARISONS = new Set(['equal', 'neq', 'lt', 'lte', 'gt', 'gte']);

function bindsInRef(term, name) {
  if (term === null || typeof term !== 'object') return false;
  if (Array.isArray(term)) return term.some((item) => bindsInRef(item, name));
  if (term.kind === 'Ref') {
    return term.path.some((seg) => seg.kind === 'Var' && seg.name === name)
      || term.path.some((seg) => bindsInRef(seg, name));
  }
  return Object.entries(term).some(([field, value]) => field !== 'fn' && bindsInRef(value, name));
}

function holds(name, a, b) {
  if (name === 'equal') return equal(a, b);
  if (name === 'neq') return !equal(a, b);
  const sign = compare(a, b);
  return name === 'lt' ? sign < 0 : name === 'lte' ? sign <= 0 : name === 'gt' ? sign > 0 : sign >= 0;
}

function* evalComparison(call, env) {
  const [left, right] = call.args;
  const [varTerm, other] = left.kind === 'Var' ? [left, right] : [right, left];
  for (const [value, e] of evaluate(other, env)) {
    const bound = e.lookup(varTerm.name);
    if (bound === undefined) continue;
    const [a, b] = left.kind === 'Var' ? [bound, value] : [value, bound];
    if (holds(call.target.name, a, b)) yield e;
  }
}

function comparisonVar(call, env) {
  if (call.kind !== 'Call' || call.target?.kind !== 'builtin'
    || !COMPARISONS.has(call.target.name) || call.args.length !== 2) return null;
  const [left, right] = call.args;
  if (left.kind === 'Var' && !env.isBound(left.name) && bindsInRef(right, left.name)) return left;
  if (right.kind === 'Var' && !env.isBound(right.name) && bindsInRef(left, right.name)) return right;
  return null;
}

intercept('literal', 'Expr', (literal, env, next) => (
  comparisonVar(literal.term, env) === null ? next() : evalComparison(literal.term, env)
));

// The same comparison as a term — a query expression, a nested call — is evaluated
// through the node table rather than as a literal, and answers its boolean value
// under each env the ref binds.
intercept('node', 'Call', function* comparisonValue(call, env, next) {
  if (comparisonVar(call, env) === null) {
    yield* next();
    return;
  }
  const [left, right] = call.args;
  const [varTerm, other] = left.kind === 'Var' ? [left, right] : [right, left];
  for (const [value, e] of evaluate(other, env)) {
    const bound = e.lookup(varTerm.name);
    if (bound === undefined) continue;
    const [a, b] = left.kind === 'Var' ? [bound, value] : [value, bound];
    yield [holds(call.target.name, a, b), e];
  }
});
