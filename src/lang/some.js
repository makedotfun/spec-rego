// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). The literal declares its
// variables local to the body (the locals stage, L012-assign, renames them apart and raises OPA's declaration
// errors: declared twice, referenced or assigned above, unused); the literal itself always holds and binds
// nothing, so its evaluator yields the environment once. What a declared variable then does is the rest of the
// body's: it is bound by unification, by a ref that iterates (`input.foos[x]`), by `some … in`, and read in the
// head.
//
// `some` reads its first term (and a second after a comma) tighter than `in`: when `in` follows, the terms are
// the key/value patterns of `some … in` and the literal is handed to that entry (L024-some-in); patterns may be
// any term there (`some {"a": x} in xs`). Without `in`, every term must be a variable, however many commas
// separate them, and anything else is a parse error.
//
// A comparison whose left side holds a still-unbound declared variable that its right side can bind
// (`some foo; foo == input.foos[foo]`) is read right side first, as OPA's safety reordering reads it: the ref
// iterates, binding the variable, and the comparison then decides. The core evaluates builtin arguments left to
// right, which would find the variable unbound and answer undefined, so that one shape stands in front of it
// (core/eval.js intercept); every other comparison is the core's.

import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { compare } from '../core/value.js';

// The `some` literal: a declaration, or a hand-over to `some … in` when `in` follows the first term or the
// second. `token` is the `some` token, already consumed.
function parseSome(p, token) {
  const terms = [p.parseTerm(11)];
  if (!p.at('in') && p.accept(',')) {
    terms.push(p.parseTerm(11));
    while (!p.at('in') && p.accept(',')) terms.push(p.parseTerm(11));
  }
  if (p.at('in')) {
    const someIn = syntaxOf('literal', 'some in');
    if (someIn !== undefined && terms.length <= 2) return someIn(p, token, terms);
    p.fail('expected ";" or newline between expressions');
  }
  if (terms.some((term) => term.kind !== 'Var')) p.fail('expected variable');
  return { kind: 'Some', text: p.text(token), vars: terms, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// A declaration holds once, binding nothing of its own.
function* evalSome(literal, env) {
  yield env;
}

defineNode('Some', evalSome);
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

// The variable names occurring in `term`, at any depth.
function varsIn(term, out = new Set()) {
  if (term === null || typeof term !== 'object') return out;
  if (term.kind === 'Var') out.add(term.name);
  for (const value of Object.values(term)) {
    if (Array.isArray(value)) value.forEach((item) => varsIn(item, out));
    else if (value !== null && typeof value === 'object') varsIn(value, out);
  }
  return out;
}

const COMPARISONS = {
  equal: (c) => c === 0,
  neq: (c) => c !== 0,
  lt: (c) => c < 0,
  lte: (c) => c <= 0,
  gt: (c) => c > 0,
  gte: (c) => c >= 0,
};

// The comparison call `term` when its left side holds a variable still unbound in `env` that its right side
// mentions (and so may bind by iterating), else null.
function bindableComparison(term, env) {
  if (term?.kind !== 'Call' || term.args.length !== 2) return null;
  if (term.target?.kind !== 'builtin' || !(term.target.name in COMPARISONS)) return null;
  const [left, right] = term.args;
  const bindable = new Set();
  const collect = (node) => {
    if (node === null || typeof node !== 'object') return;
    if (node.kind === 'Ref') node.path.forEach((segment) => varsIn(segment, bindable));
    Object.values(node).forEach((value) => {
      if (Array.isArray(value)) value.forEach(collect);
      else collect(value);
    });
  };
  collect(right);
  const waiting = [...varsIn(left)].some((name) => !env.isBound(name) && bindable.has(name));
  return waiting ? term : null;
}

// The [value, env] pairs of a bindable comparison, its right side evaluated first so it can bind the variable
// its left side waits on.
function* evalComparison(call, env) {
  const [left, right] = call.args;
  const decide = COMPARISONS[call.target.name];
  for (const [rightValue, e1] of evaluate(right, env)) {
    for (const [leftValue, e2] of evaluate(left, e1)) yield [decide(compare(leftValue, rightValue)), e2];
  }
}

intercept('literal', 'Expr', (literal, env, next) => {
  const call = bindableComparison(literal.term, env);
  if (call === null) return next();
  return (function* holds() {
    for (const [value, e] of evalComparison(call, env)) if (value === true) yield e;
  })();
});

intercept('node', 'Call', (call, env, next) => {
  const bindable = bindableComparison(call, env);
  return bindable === null ? next() : evalComparison(bindable, env);
});
