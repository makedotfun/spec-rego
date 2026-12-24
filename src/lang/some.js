// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves").
//
//
// How it is meant to work, per the contracts read in the repository:
// - The parser core hands a literal starting with `some` to this leaf's
//   `literal` syntax entry, with the `some` token already consumed.
// - `some x in xs` and `some k, v in xs` are L024-some-in's: this entry
//   reads the key/value terms (tighter than `in`, as some-in.js reads them)
//   and hands over to the `some in` entry with them, standing before `in`.
//   Key/value may be patterns there, not only variables.
// - Otherwise it is a declaration: `some x` or `some x, y, ...`, every
//   entry a variable; anything else is a parse error (only the code is
//   compared for parse errors, per DESIGN.md "What a case compares").
// - Scope is not this file's work: the `locals` stage (L012-assign) already
//   declares Some vars and renames them apart, and declarations/safety/
//   type-check already read Some literals. Evaluation is the identity:
//   the literal holds once, binding nothing itself; later literals bind
//   the declared locals. Registering a real node entry (not the stub)
//   is what marks the leaf landed for landedNode('Some') readers.

import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { compare, holds, isArray, isObject, isSet } from '../core/value.js';

// Terms before `in` bind tighter than `in` itself (as in some-in.js).
const TIGHT = 11;

function parseSome(p, token) {
  const first = p.parseTerm(TIGHT);
  const someIn = syntaxOf('literal', 'some in');
  if (p.at('in') && someIn !== undefined) return someIn(p, token, [first]);
  const terms = [first];
  while (p.accept(',')) {
    terms.push(p.parseTerm(TIGHT));
    if (terms.length === 2 && p.at('in') && someIn !== undefined) {
      return someIn(p, token, terms);
    }
  }
  for (const term of terms) {
    if (term.kind !== 'Var') p.fail('expected variable after "some"');
  }
  return { kind: 'Some', text: p.text(token), vars: terms, negated: false, with: [] };
}

function* evalSome(literal, env) {
  yield env;
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);

// A declared local may be bound by the other operand of a comparison:
// `some foo; foo == input.foos[foo]` (OPA's ir/fixpoint case). The core
// evaluates builtin arguments left to right, so an unbound variable on the
// left would make the call undefined before the ref on the right can bind
// it. When one operand is exactly that unbound variable and the other
// mentions it, evaluate the other operand first, then compare.
const COMPARE = {
  equal: (c) => c === 0, neq: (c) => c !== 0, gt: (c) => c > 0,
  gte: (c) => c >= 0, lt: (c) => c < 0, lte: (c) => c <= 0,
};

function mentions(term, name) {
  if (!term || typeof term !== 'object') return false;
  if (term.kind === 'Var') return term.name === name;
  return Object.values(term).some((v) => (Array.isArray(v)
    ? v.some((item) => mentions(item, name)) : mentions(v, name)));
}

function* evalCompareReversed(call, env) {
  const [a, b] = call.args;
  const flip = a.kind === 'Var' && env.lookup(a.name) === undefined && mentions(b, a.name);
  const first = flip ? b : a;
  const second = flip ? a : b;
  for (const [v1, e1] of evaluate(first, env)) {
    for (const [v2, e2] of evaluate(second, e1)) {
      const [left, right] = flip ? [v2, v1] : [v1, v2];
      const composite = (v) => isArray(v) || isObject(v) || isSet(v);
      const name = call.target.name;
      if (name !== 'equal' && name !== 'neq' && (composite(left) || composite(right))) continue;
      if (holds(COMPARE[name](compare(left, right)))) yield e2;
    }
  }
}

intercept('literal', 'Expr', (literal, env, next) => {
  const term = literal.term;
  const isCompare = term?.kind === 'Call' && term.target?.kind === 'builtin'
    && COMPARE[term.target.name] !== undefined && term.args.length === 2;
  if (!isCompare) return next();
  const [a, b] = term.args;
  const needsFlip = a.kind === 'Var' && env.lookup(a.name) === undefined && mentions(b, a.name);
  return needsFlip ? evalCompareReversed(term, env) : next();
});
