// L022-some: `some x, y`, declared locals and their scope (DESIGN.md "Leaves").
//
// A plain declaration names one or more variables and binds nothing itself: the
// locals stage renames each name apart from every other scope, and the safety
// and declaration stages decide whether later expressions may use it. The
// literal therefore holds once, under the environment it was given.
//
// The same keyword also opens `some x in xs` and `some k, v in xs`, whose key
// and value may be patterns or ground terms rather than variables. That form
// belongs to the `some in` entry, so it is tried first and the parser backs
// out to a variable list only when no membership declaration stands there.
// A list of three or more names is thus a plain declaration, while a trailing
// `in` after it is left for the body parser to refuse.
//
// OPA takes a ref with a variable among its keys out of the term around it and
// runs it first, so the variable is bound for the whole term even when it is
// written before the ref: `some foo; foo == input.foos[foo]` iterates the
// keys and keeps the fixpoint. Composites already ask core/iteration.js for
// those environments; a call does the same here for its arguments. Unification
// and assignment are left alone, since their own evaluators decide which side
// binds and which side is a pattern.

import { CODES } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { ready } from '../core/iteration.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

function variable(p) {
  const token = p.peek();
  if (token.type !== 'ident') p.fail('expected variable');
  p.next();
  return { kind: 'Var', name: token.value, text: token.text };
}

function parseSome(p, token) {
  const membership = syntaxOf('literal', 'some in');
  if (membership !== undefined) {
    const mark = p.mark();
    try {
      return membership(p, token);
    } catch (err) {
      if (err?.code !== CODES.parse) throw err;
      p.reset(mark);
    }
  }
  const vars = [variable(p)];
  while (p.accept(',')) vars.push(variable(p));
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', (_literal, env) => [env]);

const PATTERN_CALLS = new Set(['assign', 'eq']);

intercept('node', 'Call', function* iteratingArguments(call, env, next) {
  if (call.target?.kind === 'builtin' && PATTERN_CALLS.has(call.target.name)) {
    yield* next();
    return;
  }
  for (const first of ready(call.args, env, evaluate)) yield* next(call, first);
});
