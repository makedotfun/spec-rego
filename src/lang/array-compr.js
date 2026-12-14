// L026-array-compr: Array comprehensions `[t | body]` (DESIGN.md "Leaves").
//
// The parse function is handed the head term and the `[` with the `|` already read (L014-collections reads the
// first element and hands a `|` after it here); it reads the body up to the `]`. A body that turns out to be a
// list (`[a | b, c]`, the union operator after all) fails at the comma, which is how the collections leaf knows
// to read the composite as an array instead.
//
// The value is one array, always defined: the head term's value under every env the body holds in, in the order
// the body yields them, duplicates kept. A body that holds nowhere, or a head undefined under an env, contributes
// nothing, so the empty comprehension is `[]`, never undefined. The comprehension binds nothing outside itself:
// it answers under the env it was given, whatever its body bound.
//
// Scope is the enclosing env's, captured as bound, with one exception: a name the body declares, by `some`, by
// `:=`, or as a `some … in` pattern, is a local of the body from its declaration on, apart from an outer
// variable of the same name. The program keeps source names (the `locals` stage of L012-assign renames only its
// checked copy), so this evaluator unbinds a declared name at its declaration: a `:=` target after its right
// side has run (the right side still sees the outer variable), a `some` at the literal, a pattern before its
// domain is matched against it. A variable the body merely unifies is no declaration: bound outside, it is
// captured and must agree; unbound outside, it binds inside and stays there.

import { patternNames } from '../core/ast.js';
import { Env } from '../core/env.js';
import { evalLiteral, evaluate, match } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

function parseArrayCompr(p, first, open) {
  const body = p.parseBody(']');
  if (body.length === 0) p.fail('expected expression after "|"');
  return { kind: 'ArrayCompr', text: p.text(open), term: first, body };
}

// `env` rebuilt without the bindings of `names`, for a declaration that shadows them.
function shadowed(env, names) {
  if (!names.some((name) => env.isBound(name))) return env;
  const drop = new Set(names);
  return env.names().reduceRight(
    (out, name) => (drop.has(name) ? out : out.bind(name, env.lookup(name))),
    Env.of(env.ctx),
  );
}

const isAssign = (lit) => lit.kind === 'Expr' && !lit.negated && lit.with.length === 0
  && lit.term.kind === 'Call' && lit.term.target?.kind === 'builtin' && lit.term.target.name === 'assign'
  && lit.term.args.length === 2;

// The names a `some … in` literal declares as its key and value pattern. An `every` pattern is local to the
// `every` body alone, so it is that leaf's to shadow, and the head still sees an outer variable of its name.
function patternOf(lit) {
  if (lit.kind !== 'SomeIn') return null;
  return [...patternNames(lit.key ?? { kind: 'Scalar' }), ...patternNames(lit.value)];
}

// The envs of `body` from the `from`-th literal on, each declaration shadowing as it is met.
function* evalComprBody(body, from, env) {
  if (from === body.length) {
    yield env;
    return;
  }
  const lit = body[from];
  if (isAssign(lit)) {
    const [target, value] = lit.term.args;
    for (const [v, e] of evaluate(value, env)) {
      for (const bound of match(target, v, shadowed(e, patternNames(target)))) {
        yield* evalComprBody(body, from + 1, bound);
      }
    }
    return;
  }
  if (lit.kind === 'Some' && lit.with.length === 0) {
    yield* evalComprBody(body, from + 1, shadowed(env, lit.vars.map((v) => v.name)));
    return;
  }
  const pattern = patternOf(lit);
  const start = pattern === null ? env : shadowed(env, pattern);
  for (const e of evalLiteral(lit, start)) yield* evalComprBody(body, from + 1, e);
}

function* evalArrayCompr(node, env) {
  const values = [];
  for (const e of evalComprBody(node.body, 0, env)) {
    for (const [value] of evaluate(node.term, e)) values.push(value);
  }
  yield [arrayOf(values), env];
}

defineSyntax('comprehension', 'array', parseArrayCompr);
defineNode('ArrayCompr', evalArrayCompr);
