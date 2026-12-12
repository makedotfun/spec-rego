// L027-set-compr: Set comprehensions `{t | body}` (DESIGN.md "The AST", "Evaluation", "Scope"). The collections
// leaf has read the head term `t` and the `|` when this leaf's parse function is called, so what is left is the
// body and the closing brace; a body that is no body but a list (`{a | b, c}`, the union operator after all) is
// the collections leaf's to spot from the parse error and the comma it stops at.
//
// The body runs under the environment around the comprehension, so a variable bound there is seen inside it, and
// it runs once for every way it can hold. A variable the body itself declares, by `:=`, `some` or `some … in`,
// is a fresh local from that literal on and hides any outer binding of its name, as OPA's renamed locals do;
// a `:=`'s right side still sees the outer bindings, as it is read before the declaration. The head
// term's value under each binding of the body is an element; equal values are one element, in the order `setOf`
// keeps them. Bindings the body or the head makes are the comprehension's own: the value is yielded under the
// environment it was asked for, unchanged, and a body that never holds gives the empty set, not no value at all.

import { Env } from '../core/env.js';
import { evalLiteral, evaluate, match } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { setOf } from '../core/value.js';

function parseSetCompr(p, term, open) {
  if (p.at('}')) p.fail('unexpected } token');
  const body = p.parseBody('}');
  return { kind: 'SetCompr', text: p.text(open), term, body };
}

// The names a pattern term binds: a variable, or an array's items and an object's values, recursively.
function patternNames(term, out) {
  if (term === null || term === undefined) return out;
  if (term.kind === 'Var') out.add(term.name);
  else if (term.kind === 'ArrayTerm') term.items.forEach((item) => patternNames(item, out));
  else if (term.kind === 'ObjectTerm') term.entries.forEach(([, value]) => patternNames(value, out));
  return out;
}

// The names `literal` declares, or null when it declares none: a `some`'s variables, a `some … in`'s pattern.
function declaredBy(literal) {
  if (literal.kind === 'Some') return new Set(literal.vars.map((v) => v.name));
  if (literal.kind === 'SomeIn') return patternNames(literal.value, patternNames(literal.key, new Set()));
  return null;
}

// `env` without the bindings of `names`, so a declared local starts unbound however the outer body bound it.
function hiding(env, names) {
  let out = Env.of(env.ctx);
  for (const name of env.names().reverse()) if (!names.has(name)) out = out.bind(name, env.lookup(name));
  return out;
}

const isAssign = (literal) => literal.kind === 'Expr' && !literal.negated && literal.with.length === 0
  && literal.term.kind === 'Call' && literal.term.target?.kind === 'builtin'
  && literal.term.target.name === 'assign' && literal.term.args.length === 2;

// The environments the body literals from the `at`-th on hold under, each declaration hiding its names first.
// A `:=` is run here rather than by its own evaluator, whose match would compare a declared name against the
// outer binding it should hide; its right side is evaluated before the hiding, its target matched after it.
function* bodyBindings(body, env, at = 0) {
  if (at === body.length) {
    yield env;
    return;
  }
  const literal = body[at];
  if (isAssign(literal)) {
    const [target, value] = literal.term.args;
    const names = patternNames(target, new Set());
    for (const [v, e] of evaluate(value, env)) {
      for (const next of match(target, v, hiding(e, names))) yield* bodyBindings(body, next, at + 1);
    }
    return;
  }
  const declared = declaredBy(literal);
  const start = declared === null ? env : hiding(env, declared);
  for (const next of evalLiteral(literal, start)) yield* bodyBindings(body, next, at + 1);
}

function* evalSetCompr(node, env) {
  const elements = [];
  for (const bound of bodyBindings(node.body, env)) {
    for (const [value] of evaluate(node.term, bound)) elements.push(value);
  }
  yield [setOf(elements), env];
}

defineSyntax('comprehension', 'set', parseSetCompr);
defineNode('SetCompr', evalSetCompr);
