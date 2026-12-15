// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves").
//
// The parse function reads one term, and a second after a comma, tighter than `in` itself. When `in` follows
// it is not this leaf's literal at all: the terms (patterns, not only variables: `some {"a": x} in xs`,
// `some "a", x in obj`) are handed to the `some in` entry (L024-some-in) with the `in` still unread, as
// DESIGN.md "The parser" describes. Otherwise every term read must be a variable, and further declared
// variables may follow after commas.
//
// A declaration itself binds nothing: the literal holds exactly once. What it does is scope. From the
// declaration on, each name is a fresh local of the enclosing body, apart from any outer variable of the same
// name (the `locals` stage of L012-assign renames it so in its checked copy; the program itself keeps source
// names). So the evaluator answers an env with those names unbound, however the outer scope bound them: a
// later `x = …` binds the declared local, never compares against a captured value, and a reference before the
// declaration still saw the outer variable, as OPA's rewrite leaves it. The compile errors of a declaration
// (`var x assigned above`, `declared var x unused`, `arg x redeclared`, …) are the `locals` stage's and the
// modules stage's, already raised before evaluation.

import { Env } from '../core/env.js';
import { intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

function parseSome(p, token) {
  const terms = [p.parseTerm(11)];
  if (p.accept(',')) terms.push(p.parseTerm(11));
  if (p.at('in')) {
    const someIn = syntaxOf('literal', 'some in');
    if (someIn === undefined) p.fail('unexpected "in" after "some" variables');
    return someIn(p, token, terms);
  }
  const vars = [...terms];
  while (p.accept(',')) vars.push(p.parseTerm(11));
  for (const v of vars) if (v.kind !== 'Var') p.fail('expected variable');
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

// `env` with `names` unbound: every other binding kept, in its own order.
function unbound(env, names) {
  const kept = env.names().filter((name) => !names.includes(name));
  if (kept.length === env.names().length) return env;
  let out = Env.of(env.ctx);
  for (const name of kept.reverse()) out = out.bind(name, env.lookup(name));
  return out;
}

function* evalSome(literal, env) {
  yield unbound(env, literal.vars.map((v) => v.name));
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);

// The evaluation core answers a `Some` literal itself, with the env unchanged; this leaf's evaluator stands in
// front of it, so a declaration shadows an outer binding of its name.
intercept('literal', 'Some', evalSome);
