// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Evaluation"). A negated literal holds when
// its expression has no value under the bindings around it: an undefined expression and a `false` one both
// make it hold, and nothing the expression binds escapes. A builtin error inside the negation makes it
// undefined instead, as OPA's topdown does: the error is set aside and the negation does not succeed on it.
// In a query, a negated call or composite is captured first, as OPA's query capture rewrites it: the term
// is evaluated outside the negation, and an undefined term leaves the query undefined.
//
// The leaf also carries OPA's safety reordering for the bodies it touches: a variable a negated literal
// needs may be bound by a literal after it, so bodies are reordered to run producers first, and a nested
// declaration that shadows an outer name is renamed apart (not/safety.js, not/rename.js). When the compile
// core's own safety check refuses a program this analysis accepts, the remaining checks are asked again
// over a respelled copy (not/respell.js).

import { checkCalls } from '../compiler/modules/calls.js';
import { runChecks } from '../compiler/modules/checks.js';
import { checkRefs } from '../compiler/modules/refs.js';
import { afterStages, onStageError } from '../core/compile.js';
import { defineStage } from '../core/registry.js';
import { Env } from '../core/env.js';
import { CODES, RegoError, compileErrors } from '../core/errors.js';
import { evalBody, evalLiteral, evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { copyOf } from '../core/respell.js';
import { equal, holds } from '../core/value.js';
import { parseNot } from './not/parse.js';
import { renameProgram } from './not/rename.js';
import { checkReferencedAbove, checkSomeNegatedRefs } from './not/scan.js';
import { resolveNotBodies } from './not/resolve.js';
import { respellProgram } from './not/respell.js';
import { firstUnsafe, orderedModules, reorderProgram } from './not/program.js';
import { boundNamesOf } from './not/program.js';
import { callArity, extractLiteral, firstValue } from './not/extract.js';

defineSyntax('literal', 'not', parseNot);

defineStage('imports', (program) => {
  checkSomeNegatedRefs(program);
});

// Whether `iterable` yields anything, the iterator closed after the first answer.
function hasAny(iterable) {
  const it = iterable[Symbol.iterator]();
  const step = it.next();
  it.return?.();
  return !step.done;
}

const isBuiltinError = (err) => err instanceof RegoError
  && (err.code === CODES.evalBuiltin || err.code === CODES.evalType);

// Whether `iterable` yields anything, a builtin error on the way counting as no answer and reported:
// outside strict mode such an error only leaves its expression undefined.
function probe(iterable, env) {
  const before = env.ctx.builtinErrors.length;
  try {
    return { any: hasAny(iterable), errored: env.ctx.builtinErrors.length !== before };
  } catch (err) {
    if (!isBuiltinError(err)) throw err;
    if (env.ctx.strict) throw err;
    return { any: false, errored: true };
  }
}

// The envs of a negation over `inner` (a literal, or a body as an array): the input env once when the
// inner evaluation has no answer. A builtin error inside a negated expression leaves the negation
// undefined; inside a negated body it only leaves the body undefined, and the negation holds.
function* negate(inner, env) {
  const answers = Array.isArray(inner) ? evalBody(inner, env) : evalLiteral(inner, env);
  const { any, errored } = probe(answers, env);
  if (!any && (Array.isArray(inner) || !errored)) yield env;
}

const CAPTURED = new Set(['ArrayTerm', 'ObjectTerm', 'SetTerm', 'ArrayCompr', 'SetCompr', 'ObjectCompr', 'Template']);

function capturedTerm(term) {
  if (CAPTURED.has(term.kind)) return true;
  if (term.kind !== 'Call' || term.target === null) return false;
  return !(term.target.kind === 'builtin' && (term.target.name === 'eq' || term.target.name === 'assign'));
}

const queryLiterals = new WeakMap();

function inQuery(literal, env) {
  const program = env.ctx.program;
  if (!queryLiterals.has(program)) queryLiterals.set(program, new Set(program.query));
  return queryLiterals.get(program).has(literal);
}

// A negated query literal over a captured term: the term is evaluated first, and the negation holds when
// it has a value and every value is false.
function* negateCaptured(term, env) {
  if (term.kind === 'Call') {
    const arity = callArity(term, env);
    if (arity !== null && term.args.length === arity + 1) {
      const got = firstValue({ ...term, args: term.args.slice(0, arity) }, env);
      if (got === null) return;
      const out = firstValue(term.args[arity], got[1]);
      if (out === null) return;
      if (!equal(got[0], out[0])) yield env;
      return;
    }
  }
  let any = false;
  for (const [value] of evaluate(term, env)) {
    any = true;
    if (holds(value)) return;
  }
  if (any) yield env;
}

function* evalNot(literal, env) {
  if (literal.kind === 'Not') {
    yield* negate(literal.body, env);
    return;
  }
  if (literal.kind === 'Expr' && capturedTerm(literal.term) && inQuery(literal, env)) {
    yield* negateCaptured(literal.term, env);
    return;
  }
  const extracted = extractLiteral({ ...literal, negated: false }, env);
  if (extracted === null) return;
  const { any, errored } = probe(evalLiteral(extracted[0], extracted[1]), env);
  if (!any && !errored) yield env;
}

defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));

// An `and` or `or` operand is a scope of its own: the variables it binds are shadowed in the environment
// it runs under, and nothing it binds escapes.
function shadowed(env, names) {
  if (names.size === 0) return env;
  let out = Env.of(env.ctx);
  for (const name of env.names()) if (!names.has(name)) out = out.bind(name, env.lookup(name));
  return out;
}

const operandNames = new WeakMap();

function namesOf(literal, side, env) {
  if (!operandNames.has(literal)) operandNames.set(literal, {});
  const known = operandNames.get(literal);
  if (known[side] === undefined) known[side] = boundNamesOf(literal[side], env.ctx.program.tree);
  return known[side];
}

function* evalAnd(literal, env) {
  if (!probe(evalBody(literal.left, shadowed(env, namesOf(literal, 'left', env))), env).any) return;
  if (probe(evalBody(literal.right, shadowed(env, namesOf(literal, 'right', env))), env).any) yield env;
}

function* evalOr(literal, env) {
  if (probe(evalBody(literal.left, shadowed(env, namesOf(literal, 'left', env))), env).any) {
    yield env;
    return;
  }
  if (probe(evalBody(literal.right, shadowed(env, namesOf(literal, 'right', env))), env).any) yield env;
}

intercept('literal', 'And', (literal, env) => evalAnd(literal, env));
intercept('literal', 'Or', (literal, env) => evalOr(literal, env));

function mappedErrors(errors, renamed) {
  return errors.map(({ code, message }) => {
    let text = message;
    for (let pass = 0; pass < 5; pass += 1) {
      const before = text;
      for (const [fresh, source] of renamed) text = text.split(fresh).join(source);
      if (text === before) break;
    }
    return { code, message: text };
  });
}

// The core's check families over a respelled copy of `program`: the families its own run could not see
// into a `not` body (declarations there, call kinds, refs, recursion) judge the spelled-out program, and
// their errors are read back in source names.
function checkRespell(program) {
  const copy = { modules: copyOf(program.modules), query: copyOf(program.query), tree: program.tree };
  const renamed = respellProgram(copy);
  const ordered = orderedModules(copy.modules);
  try {
    runChecks(ordered, program.tree, copy.query);
  } catch (err) {
    if (err?.code === CODES.unsafeVar) {
      const errors = [];
      checkCalls(ordered, program.tree, copy.query, errors, 'kinds');
      if (errors.length === 0) checkRefs(ordered, program.tree, copy.query, errors);
      if (errors.length > 0) throw compileErrors(mappedErrors(errors, renamed));
      return;
    }
    if (err?.errors !== undefined) throw compileErrors(mappedErrors(err.errors, renamed));
    throw err;
  }
}

function checkSafe(program) {
  const unsafe = firstUnsafe(program);
  if (unsafe !== null) {
    throw compileErrors([{ code: CODES.unsafeVar, message: `var ${unsafe} is unsafe` }]);
  }
}

// Safety, renaming and reordering run once every stage has passed: the core's checks have had their say,
// and a program they accepted but OPA refuses (a variable unsafe inside a `not` body, a wildcard in a
// negation) is refused here.
afterStages((program) => {
  resolveNotBodies(program);
  checkReferencedAbove(program);
  renameProgram(program);
  checkSafe(program);
  checkRespell(program);
  reorderProgram(program);
});

// The core's safety refusal reviewed: this leaf's analysis decides, and when the program is safe the
// families the refusal cut short (recursion, call kinds, refs) run over a respelled copy.
onStageError((stage, error, program) => {
  if (program.tree === null) return false;
  // A declaration refusal of the core's is reviewed for the referenced-above error OPA reports first.
  if (error?.code === CODES.compile && (stage === 'modules' || stage === 'locals')) {
    checkReferencedAbove(program);
    return false;
  }
  if (stage !== 'modules' || error?.code !== CODES.unsafeVar) return false;
  resolveNotBodies(program);
  checkReferencedAbove(program);
  checkSafe(program);
  checkRespell(program);
  return true;
});
