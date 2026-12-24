// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves").
//
// A `some` declaration names locals of the body it stands in: from there on the name is a
// new variable, shadowing any outer one, and the locals stage (L012-assign) renames it
// apart, refuses a second declaration and reports one nothing uses (`declared var x
// unused`). The literal itself binds nothing and holds once, under the env around it; what
// binds the declared variables is the rest of the body, by unification, by a ref that
// iterates, or by `:=` where OPA allows it.
//
// Parsing is OPA's, and one entry reads both forms that start with the keyword. A term
// followed by `in`, or two terms and then `in`, is `some … in` (L024-some-in): the terms
// are patterns, read tighter than `in` itself, and they are handed to the `some in` entry
// of the literal table, which reads the domain. Anything else is a declaration, and every
// name in it must be a variable: `some x`, `some x, y, z`. A root document named here
// (`some input`) is read as the variable it declares, so the stages after this one give
// OPA's answer for it rather than the parser refusing it. A pattern with no `in` after it
// (`some [a, b]`, `some 1`) is a parse error, as is a declaration holding a non-variable.

import { evaluate, intercept } from '../core/eval.js';
import { equal } from '../core/value.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX, ROOT_DOCUMENTS } from '../core/syntax.js';

// Patterns bind tighter than `in`: the landed parseTerm(min) keeps operators of power >= min.
const POWER = INFIX.in.power + 1;

/** The variable `term` declares, or null when it declares none. A bare `data`/`input` is its variable. */
function declaredVar(term) {
  if (term.kind === 'Var') return term;
  const root = term.kind === 'Ref' && term.path.length === 0 && ROOT_DOCUMENTS.includes(term.head.name);
  return root ? { kind: 'Var', name: term.head.name, text: term.text } : null;
}

/** A `some … in` literal of the patterns already read, the parser standing on the `in`. */
function someIn(p, token, patterns) {
  const entry = syntaxOf('literal', 'some in');
  if (entry !== undefined) return entry(p, token, patterns);
  p.expect('in');
  const domain = p.parseTerm(0);
  const [key, value] = patterns.length === 2 ? patterns : [null, patterns[0]];
  return { kind: 'SomeIn', text: p.text(token), key, value, domain, negated: false, with: [] };
}

/** The declaration literal of `vars`, each checked to be a variable. */
function declaration(p, token, terms) {
  const vars = terms.map(declaredVar);
  if (vars.some((v) => v === null)) p.fail('expected variable in some declaration');
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

/** The `some` literal after the token the parser core has consumed: a declaration, or `some … in`. */
function parseSome(p, token) {
  const first = p.parseTerm(POWER);
  if (p.at('in')) return someIn(p, token, [first]);
  if (!p.at(',')) return declaration(p, token, [first]);
  p.next();
  const second = p.parseTerm(POWER);
  if (p.at('in')) return someIn(p, token, [first, second]);
  const terms = [first, second];
  while (p.accept(',')) terms.push(p.parseTerm(POWER));
  return declaration(p, token, terms);
}

defineSyntax('literal', 'some', parseSome);

/** The envs under which a declaration holds: the env around it, once, binding nothing. */
function* evalSome(_literal, env) {
  yield env;
}

defineNode('Some', evalSome);

// The core this leaf lands over answers a `Some` literal itself; this stands in front of it.
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

// A declared variable is bound by the rest of the body, and OPA's planner hoists a dynamic
// term before the call that reads it: in `some foo; foo == input.foos[foo]` the ref is
// evaluated first, binding `foo` by iteration, and only then compared. The core evaluates
// call arguments left to right, so an unbound variable on the left would make the whole
// `equal` undefined before the ref could bind it. Stand in front of an `equal` literal
// whose one side is such a variable occurring in the other side, and evaluate that other
// side first; every other literal is the core's.
function mentions(term, name) {
  if (!term || typeof term !== 'object') return false;
  if (term.kind === 'Var') return term.name === name;
  return Object.values(term).some((v) => (Array.isArray(v)
    ? v.some((item) => mentions(item, name))
    : mentions(v, name)));
}

function* evalEqualReordered(literal, env, next) {
  const term = literal.term;
  const isEqual = term?.kind === 'Call' && term.target?.kind === 'builtin'
    && term.target.name === 'equal' && term.args.length === 2;
  if (!isEqual || literal.negated) {
    yield* next();
    return;
  }
  const [a, b] = term.args;
  const open = (t, other) => t.kind === 'Var' && env.lookup(t.name) === undefined
    && mentions(other, t.name);
  if (!open(a, b) && !open(b, a)) {
    yield* next();
    return;
  }
  const [first, second] = open(a, b) ? [b, a] : [a, b];
  for (const [v1, e1] of evaluate(first, env)) {
    for (const [v2, e2] of evaluate(second, e1)) {
      if (equal(v1, v2)) yield e2;
    }
  }
}

intercept('literal', 'Expr', evalEqualReordered);
