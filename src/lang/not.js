// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// A negated literal holds when the expression it negates does not. The inner expression is evaluated under the
// variables bound around it; nothing it binds escapes, save a variable a dynamic subterm binds (below). A
// conflict or a strict builtin error inside still stops the query, as OPA's does; a builtin error that is not
// strict makes the inner expression undefined, so the negation holds.
//
// OPA's compiler rewrites a negated expression before it runs, and the evaluation here follows the rewrite:
// a comparison is flipped (`not a == b` is `a != b`, so an undefined operand fails it); a dynamic subterm in
// an operand position is evaluated outside the negation (not/hoist.js), so it must be defined, its iteration
// gives a row each and a variable it binds escapes; a call's arguments must be defined for the negation to
// hold (`not count(input.b)` fails, `not count(input.a)` with a number `a` holds on the builtin error); a
// composite, comprehension or template term is captured, so it must be defined and `false` to hold. A ref, a
// call and a unification are negated as they stand: undefined or `false` holds.
//
// Under `import future.keywords`, `import future.keywords.not` or `import rego.v2` the negated thing may be an
// explicit body, `not { … }`, which holds when the body yields nothing; without such an import `{ … }` after
// `not` is a set or object term, as in v1. The parser core records only `and`/`or` in `p.logic`, so the import
// that enables the explicit body is read from the module's import tokens.
//
// OPA's safety stage reorders a body so a negated literal runs after the literals that bind its variables
// (`not a = f(1); a = f(2)`); not/program.js does that reordering and spells the explicit body for the compile
// checks that walk no `Not` body, and not/checks.js resolves a block's body and raises the errors those
// checks miss, `var x referenced above` and a wildcard left unsafe among them.

import { catalogueEntry } from '../core/catalogue.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES, regoError } from '../core/errors.js';
import { evalBody, evalLiteral, evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { spelling } from '../core/respell.js';
import { nodeAt } from '../core/rule-tree.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';
import {
  hasNegated, needsSpelledChecks, resolveBlocks, spelledCheckError, wildcardUnsafe,
} from './not/checks.js';
import { builtinName, hoistedTerms, isComparison, isEq, isMember, mapHoisted } from './not/hoist.js';
import { referencedAbove, reorderProgram, spellProgram } from './not/program.js';

// Whether the module being parsed enables the explicit body: an import of `future.keywords`,
// `future.keywords.not` or `rego.v2` among the tokens before this literal. A query has no imports.
function explicitBody(p) {
  const tokens = p.tokens;
  for (let i = 0; i + 3 < p.pos; i += 1) {
    if (tokens[i].type !== 'keyword' || tokens[i].value !== 'import') continue;
    const [head, dot, name] = [tokens[i + 1], tokens[i + 2], tokens[i + 3]];
    if (head.type !== 'ident' || dot.value !== '.' || name.type !== 'ident') continue;
    if (head.value === 'rego' && name.value === 'v2') return true;
    if (head.value !== 'future' || name.value !== 'keywords') continue;
    if (tokens[i + 4]?.value !== '.') return true;
    if (tokens[i + 5]?.value === 'not') return true;
  }
  return false;
}

defineSyntax('literal', 'not', (p, token) => {
  if ((p.at('{') || p.at('(')) && explicitBody(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined && logicNot.name !== 'stub') return logicNot(p, null, token);
  }
  if (p.at('{') && explicitBody(p)) {
    p.next();
    if (p.at('}')) p.fail('found empty body');
    const body = p.parseBody('}');
    return { kind: 'Not', text: p.text(token), body, negated: true, with: [] };
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = { kind: 'Call', text: p.text(token), fn: makeBuiltinRef(fnName), args: [term, right],
      target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
});

const FLIPPED = { equal: 'neq', neq: 'equal', lt: 'gte', gte: 'lt', lte: 'gt', gt: 'lte' };
const COMPOSITES = new Set(['ArrayTerm', 'ObjectTerm', 'SetTerm', 'Template']);

const constant = (value) => ({ kind: 'Scalar', value, text: '' });
const exprLiteral = (term) => ({ kind: 'Expr', text: term.text, term, negated: false, with: [] });

function anyEnv(iterable) {
  const it = iterable[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  return any;
}

// A builtin error inside a negation makes the thing it was evaluating undefined, and is set aside for the
// strict answer; every other error stops the query. The core does this for the builtins it evaluates through
// the registry, but not for its simple builtins, whose errors arrive here as throws.
function attempt(env, run, fallback) {
  try {
    return run();
  } catch (err) {
    if (err?.code !== CODES.evalType && err?.code !== CODES.evalBuiltin) throw err;
    if (!env.ctx.builtinErrors.includes(err)) env.ctx.builtinErrors.push(err);
    return fallback;
  }
}

const defined = (term, env) => attempt(env, () => anyEnv(evaluate(term, env)), false);

// The terms that must be defined for the negation of a call, unification or membership to hold: a call's
// arguments (its output pattern aside), a membership's operands, a unification's composite operands. A ref
// operand of a unification may be undefined; that is what the negation is for.
function mustBeDefined(term, env) {
  if (isMember(term)) return term.args;
  if (isEq(term)) return term.args.filter((arg) => COMPOSITES.has(arg.kind));
  let arity;
  if (term.target?.kind === 'builtin') arity = catalogueEntry(term.target.name)?.arity;
  else if (term.target?.kind === 'function') {
    const rules = nodeAt(env.ctx.program.tree, term.target.path)?.rules;
    arity = rules?.rules[0]?.args?.length ?? rules?.default?.args?.length;
  }
  return arity !== undefined && term.args.length === arity + 1 ? term.args.slice(0, arity) : term.args;
}

// Whether the negation of the inner term (its dynamic subterms already evaluated and substituted) holds
// under `env`, for a term that is a call or a ref.
function negatedCallOrRef(term, env) {
  if (isComparison(term)) {
    const flipped = FLIPPED[builtinName(term)];
    const call = { ...term, fn: makeBuiltinRef(flipped), target: { kind: 'builtin', name: flipped } };
    return attempt(env, () => anyEnv(evalLiteral(exprLiteral(call), env)), false);
  }
  if (term.kind === 'Call') {
    if (!mustBeDefined(term, env).every((arg) => defined(arg, env))) return false;
    return !attempt(env, () => anyEnv(evalLiteral(exprLiteral(term), env)), false);
  }
  const parts = [term.head, ...term.path].filter((part) => part.kind !== 'Var' && part.kind !== 'Scalar');
  if (!parts.every((part) => defined(part, env))) return false;
  return !attempt(env, () => anyEnv(evalLiteral(exprLiteral(term), env)), false);
}

// The envs under which a negated literal holds. A dynamic subterm is evaluated first, outside the negation:
// each of its values gives a branch, with the variables it bound. A captured term (a composite, a
// comprehension, a template, a variable, a scalar) holds the negation once for each `false` value it takes.
function* evalNot(literal, env) {
  if (literal.kind === 'Not') {
    if (!attempt(env, () => anyEnv(evalBody(literal.body, env)), false)) yield env;
    return;
  }
  const hoisted = hoistedTerms(literal.term);
  function* branches(index, branchEnv, values) {
    if (index === hoisted.length) {
      yield [branchEnv, values];
      return;
    }
    const pairs = attempt(branchEnv, () => [...evaluate(hoisted[index], branchEnv)], []);
    for (const [value, nextEnv] of pairs) yield* branches(index + 1, nextEnv, [...values, value]);
  }
  for (const [branchEnv, values] of branches(0, env, [])) {
    const term = mapHoisted(literal.term, (_sub, index) => constant(values[index]));
    if (term.kind === 'Call' || term.kind === 'Ref') {
      if (negatedCallOrRef(term, branchEnv)) yield branchEnv;
    } else {
      const values2 = attempt(branchEnv, () => [...evaluate(term, branchEnv)], []);
      for (const [value] of values2) if (value === false) yield branchEnv;
    }
  }
}

defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));

spelling(spellProgram);

const referencedError = (program) => {
  const name = referencedAbove(program);
  return name === null ? null : regoError(CODES.compile, `var ${name} referenced above`);
};

// The referenced-above error is a locals-stage error, before the safety and function checks the core runs
// inside its modules stage: when one of those refuses the program, this error stands in its place. So does
// the spelled program's safety error, which names the variable OPA's reordering leaves unsafe, and an
// undefined function inside a block, which the core checks do not walk.
onStageError((stage, error, program) => {
  if (stage !== 'modules' && stage !== 'locals') return false;
  const referenced = referencedError(program);
  if (referenced !== null) throw referenced;
  if (stage === 'modules' && error?.code === CODES.unsafeVar && hasNegated(program)) {
    const spelled = spelledCheckError(program);
    const undefinedFn = spelled?.code === CODES.type && spelled.message.startsWith('undefined function');
    const spelledUnsafe = spelled?.code === CODES.unsafeVar && !spelled.message.includes('_$');
    if (spelled !== null && (spelledUnsafe || undefinedFn)) throw spelled;
  }
  return false;
});

afterStages((program) => {
  const referenced = referencedError(program);
  if (referenced !== null) throw referenced;
  if (needsSpelledChecks(program)) {
    const spelled = spelledCheckError(program);
    if (spelled !== null) throw spelled;
  }
  if (wildcardUnsafe(program)) throw regoError(CODES.unsafeVar, 'var _ is unsafe');
  resolveBlocks(program);
  reorderProgram(program);
});
