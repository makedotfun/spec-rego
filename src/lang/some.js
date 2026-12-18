// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). A `some` declaration makes its
// variables locals of the body it stands in: from there on they shadow any variable of their name around the
// body, and they start unbound, to be bound by what follows as any variable is — by unification, by a ref that
// iterates over them (`foo == input.foos[foo]`), by a call's output. The declaration itself binds nothing and
// always holds. Its compile errors are the locals and declarations stages' (a variable declared twice, one
// referenced before its declaration, one nothing uses); a `some` of a root document shadows the document
// (some/roots.js).
//
// The parser core hands this leaf the `some` token. The variables are read tighter than `in`, and when `in`
// follows the `some in` entry of L024-some-in takes over with the terms already read, patterns included; without
// it every term read must be a variable, as OPA reads `some x, y`.
//
// A declared variable bound by a ref that stands later in a call than its first read (`foo == input.foos[foo]`)
// is bound by evaluating that ref first, as OPA's RewriteDynamicTerms takes it out of the call (some/hoist.js):
// the evaluators here stand in front of the core's for a call and for an expression literal, evaluate such refs,
// and then evaluate the call under the bindings they made.

import { walk } from '../core/ast-walk.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES } from '../core/errors.js';
import { evalLiteral, evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, stageOf, syntaxOf } from '../core/registry.js';
import { hoistsFor, withHoists } from './some/hoist.js';
import { declareSomeRoots } from './some/roots.js';

// Operands bind tighter than `in`: the landed parseTerm(min) keeps operators of power >= min.
const POWER = 11;

// A term read where a variable stands: a bare root document (`some input`) is the variable it declares.
function asVar(term) {
  const bare = term.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var';
  return bare ? { kind: 'Var', name: term.head.name, text: term.text } : term;
}

function expectVar(p, term) {
  const v = asVar(term);
  if (v.kind !== 'Var') p.fail('expected variable');
  return v;
}

// The `some in` entry (L024-some-in) with the key and value terms already read.
const parseSomeIn = (p, token, terms) => syntaxOf('literal', 'some in')(p, token, terms);

function parseSome(p, token) {
  const first = asVar(p.parseTerm(POWER));
  if (p.at('in')) return parseSomeIn(p, token, [first]);
  if (p.at(',')) {
    const mark = p.mark();
    p.next();
    const second = asVar(p.parseTerm(POWER));
    if (p.at('in')) return parseSomeIn(p, token, [first, second]);
    p.reset(mark);
    const vars = [expectVar(p, first)];
    while (p.accept(',')) vars.push(expectVar(p, p.parseTerm(POWER)));
    return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
  }
  return { kind: 'Some', text: p.text(token), vars: [expectVar(p, first)], negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

/** The envs under which a `some` declaration holds: `env` itself; the declaration binds nothing. */
function* evalSome(literal, env) {
  yield env;
}

defineNode('Some', evalSome);
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

// The calls whose arguments bind their variables themselves: unification and assignment.
const isBinder = (term) => term.kind === 'Call' && term.target?.kind === 'builtin'
  && (term.target.name === 'eq' || term.target.name === 'assign');

// The hoisting stands in front of every call evaluator that reads its arguments itself (the membership calls of
// L023-in included), so it is registered once the program is compiled, after every leaf's module has loaded.
let hoisting = false;

function registerHoisting() {
  if (hoisting) return;
  hoisting = true;
  intercept('literal', 'Expr', function* exprWithHoists(literal, env, next) {
    if (literal.term.kind !== 'Call' || isBinder(literal.term)) {
      yield* next();
      return;
    }
    const refs = hoistsFor(literal.term, env);
    if (refs.length === 0) {
      yield* next();
      return;
    }
    for (const e of withHoists(refs, env)) yield* evalLiteral(literal, e);
  });
  intercept('node', 'Call', function* callWithHoists(call, env, next) {
    if (isBinder(call)) {
      yield* next();
      return;
    }
    const refs = hoistsFor(call, env);
    if (refs.length === 0) {
      yield* next();
      return;
    }
    for (const e of withHoists(refs, env)) yield* evaluate(call, e);
  });
}

afterStages((program) => {
  registerHoisting();
  declareSomeRoots(program);
});

// A root document a `some` declares is a local from there on, which the stages after the locals stage read as
// the document until the rewrite above runs: `some data; data = 1` is a match error to the type checker and a
// recursion to the recursion stage, where OPA, rewriting the local first, sees a variable. When one of those
// stages refuses a program that declares a root, the rewrite runs and the stage is asked again; an unsafe
// declared root the rewrite finds is OPA's error, which safety reports before types.
function declaresRoot(program) {
  let found = false;
  walk([...program.modules, ...program.query], (node) => {
    if (found) return false;
    if (node.kind === 'Some' && node.vars.some((v) => v.name === 'data' || v.name === 'input')) found = true;
    return !found;
  });
  return found;
}

onStageError((stage, error, program) => {
  if (!['modules', 'safety', 'recursion', 'types'].includes(stage) || !declaresRoot(program)) return false;
  declareSomeRoots(program);
  try {
    stageOf(stage)(program);
    return true;
  } catch (again) {
    if (again?.code === CODES.unsafeVar) throw again;
    return false;
  }
});
