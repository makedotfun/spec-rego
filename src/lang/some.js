// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves").
//
// The parser entry reads the terms after `some` tighter than `in`, as OPA
// reads them: when `in` follows the first term, or the second of two, the
// literal is `some … in` and the `some in` entry (L024-some-in) finishes it,
// patterns included (`some {"foo": x} in xs`, `some "foo", x in obj`).
// Otherwise every term must be a variable, and the literal declares them:
// a `Some` node holding its `vars`. The declaration itself binds nothing and
// always holds, so its evaluator answers the environment it was asked under,
// once. What the declaration means for scope — the name is a new local from
// here to the end of its body, shadowing any outer one, and the errors of a
// name declared twice, assigned before, or never used — is the compile
// stages' work over this node: `locals` (L012-assign, this leaf's parent)
// renames and checks declared locals, `declarations` (L032) reports the
// misused ones, and `safety` (L031) reorders around them.

import { evaluate, intercept } from '../core/eval.js';
import { equal } from '../core/value.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX } from '../core/syntax.js';

// Operands bind tighter than `in`: the landed parseTerm(min) keeps operators
// of power >= min (as L025-every reads its key and value).
const POWER = INFIX.in.power + 1;

// The `Some` literal declaring `vars`, each of which must be a variable.
function declaration(p, token, vars) {
  for (const v of vars) {
    if (v.kind !== 'Var') p.fail('expected variable');
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

// The `some` entry of the literal table. `token` is the `some` token, already
// consumed by the parser core.
function parseSome(p, token) {
  const first = p.parseTerm(POWER);
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, first, undefined);
  if (!p.accept(',')) return declaration(p, token, [first]);
  const second = p.parseTerm(POWER);
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, first, second);
  const vars = [first, second];
  while (p.accept(',')) vars.push(p.parseTerm(POWER));
  if (p.at('in')) p.fail('expected at most two terms before `in`');
  return declaration(p, token, vars);
}

defineSyntax('literal', 'some', parseSome);

// A declaration holds once, binding nothing: the variables it names are bound
// by the literals after it, under the names the compile stages gave them.
function evalSome(literal, env) {
  return [env];
}

defineNode('Some', evalSome);

// The core this leaf lands over answers `Some` literals itself; this stands
// in front of it, as the other lang leaves' evaluators do.
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

// A declared local may be bound by iteration inside the other side of an
// equality (`some foo; foo == input.foos[foo]`, examples ex2): safety counts
// the ref segment as binding foo, so the side holding the ref must be
// evaluated before the side that merely reads the variable, or the read
// finds it unbound and the literal silently fails. Only that order is
// changed; the comparison itself still binds nothing.
function varsOf(term, out = new Set()) {
  if (term.kind === 'Var') out.add(term.name);
  for (const part of term.items ?? term.args ?? []) varsOf(part, out);
  for (const [key, value] of term.entries ?? []) { varsOf(key, out); varsOf(value, out); }
  if (term.kind === 'Ref') {
    varsOf(term.head, out);
    for (const seg of term.path) varsOf(seg, out);
  }
  if (term.body) for (const literal of term.body) varsOf(literal.term ?? literal, out);
  return out;
}

function refVarsOf(term, out = new Set()) {
  if (term.kind === 'Ref') {
    for (const seg of term.path) varsOf(seg, out);
    return out;
  }
  for (const part of term.items ?? term.args ?? []) refVarsOf(part, out);
  for (const [key, value] of term.entries ?? []) { refVarsOf(key, out); refVarsOf(value, out); }
  return out;
}

const isEqual = (term) => term.kind === 'Call' && term.target?.kind === 'builtin'
  && term.target.name === 'equal' && term.args.length === 2;

function* evalEqual(call, env) {
  const [a, b] = call.args;
  const boundByB = [...refVarsOf(b)].some((name) => varsOf(a).has(name) && !env.isBound(name));
  const [first, second] = boundByB ? [b, a] : [a, b];
  for (const [value, e] of evaluate(first, env)) {
    for (const [other, bound] of evaluate(second, e)) {
      if (equal(value, other)) yield bound;
    }
  }
}

intercept('literal', 'Expr', (literal, env, next) => (isEqual(literal.term) ? evalEqual(literal.term, env) : next()));
