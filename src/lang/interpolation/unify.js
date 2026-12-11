// Unification and function arguments for L036-interpolation. Unification against a template
// needs the template matcher wherever the template stands in a pattern, so `eq` calls
// holding one are intercepted and solved here, templates open like the patterns they are. A
// function argument holding a template is matched after the body, as OPA's rewrite of a
// template in a head moves it there: the body binds the template's variables first, and the
// template then meets the argument value it stands for.

import { mapChildren, patternNames } from '../../core/ast.js';
import { agreedValue, anyValue, defaultValue, definitionValues } from '../../core/definitions.js';
import { Env } from '../../core/env.js';
import { CODES, regoError } from '../../core/errors.js';
import { evalBody, evaluate, match } from '../../core/eval.js';
import { nodeAt } from '../../core/rule-tree.js';
import { refPathText } from '../../core/text.js';
import { compare, equal } from '../../core/value.js';
import { unifyTerms } from '../unify.js';
import { holdsTemplate, matchTemplate } from './match.js';

// The variables of a comprehension body that its literals declare.
function declaredIn(body, bound) {
  for (const lit of body) {
    if (lit.kind === 'Expr' && lit.term.kind === 'Call' && lit.term.infix === ':=') {
      for (const name of patternNames(lit.term.args[0])) bound.add(name);
    } else if (lit.kind === 'Some') {
      for (const v of lit.vars) bound.add(v.name);
    } else if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
      if (lit.key) for (const name of patternNames(lit.key)) bound.add(name);
      for (const name of patternNames(lit.value)) bound.add(name);
      if (lit.kind === 'Every') declaredIn(lit.body, bound);
    }
  }
}

// The variables `term` reads that nothing around it has bound: a comprehension's own
// declarations are bound inside it, and a ref's head name is a variable only when it is
// neither a root document nor a call's function name.
function freeVars(term, bound, out) {
  if (term === null || typeof term !== 'object') return;
  if (term.kind === 'Var') {
    if (!bound.has(term.name)) out.add(term.name);
    return;
  }
  if (term.kind === 'Ref') {
    if (term.head.kind === 'Var') {
      if (term.head.name !== 'data' && term.head.name !== 'input') freeVars(term.head, bound, out);
    } else {
      freeVars(term.head, bound, out);
    }
    for (const seg of term.path) freeVars(seg, bound, out);
    return;
  }
  if (term.kind === 'Call') {
    if (term.fn.kind === 'Ref') {
      for (const seg of term.fn.path) freeVars(seg, bound, out);
    } else {
      freeVars(term.fn, bound, out);
    }
    for (const arg of term.args) freeVars(arg, bound, out);
    return;
  }
  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    const inner = new Set(bound);
    declaredIn(term.body, inner);
    mapChildren(term, (child) => {
      freeVars(child, inner, out);
      return child;
    });
    return;
  }
  mapChildren(term, (child) => {
    freeVars(child, bound, out);
    return child;
  });
}

// Whether `term` is a pattern still open under `env`, a template with a free variable
// counting as the pattern it is.
function isOpen(term, env) {
  if (term.kind === 'Var') return !env.isBound(term.name);
  if (term.kind === 'ArrayTerm') return term.items.some((item) => isOpen(item, env));
  if (term.kind === 'ObjectTerm') return term.entries.some(([, value]) => isOpen(value, env));
  if (term.kind === 'Template') {
    const vars = new Set();
    freeVars(term, new Set(), vars);
    return [...vars].some((name) => !env.isBound(name));
  }
  return false;
}

function* evaluatedKeys(entries, index, env, keys) {
  if (index === entries.length) {
    yield [keys, env];
    return;
  }
  for (const [key, e] of evaluate(entries[index][0], env)) {
    yield* evaluatedKeys(entries, index + 1, e, [...keys, key]);
  }
}

// Two objects as patterns: their values paired over equal keys, or nothing.
function* objectPairs(a, b, env) {
  if (a.entries.length !== b.entries.length) return;
  for (const [aKeys, e1] of evaluatedKeys(a.entries, 0, env, [])) {
    for (const [bKeys, e2] of evaluatedKeys(b.entries, 0, e1, [])) {
      const aSorted = aKeys.map((key, i) => [key, a.entries[i][1]]).sort((x, y) => compare(x[0], y[0]));
      const bSorted = bKeys.map((key, i) => [key, b.entries[i][1]]).sort((x, y) => compare(x[0], y[0]));
      if (aSorted.every((pair, i) => equal(pair[0], bSorted[i][0]))) {
        yield [aSorted.map((pair, i) => [pair[1], bSorted[i][1]]), e2];
      }
    }
  }
}

// One pair of terms broken into the pairs under it, each with its env. A template against an
// open pattern is evaluated and the pattern matched against its strings; against anything
// else the other side is evaluated and the template matched against its values.
function* pairStep(a, b, env) {
  if (a.kind === 'Template') {
    if (isOpen(b, env)) {
      for (const [value, e] of evaluate(a, env)) {
        for (const bound of match(b, value, e)) yield [[], bound];
      }
    } else {
      for (const [value, e] of evaluate(b, env)) {
        for (const bound of matchTemplate(a, value, e)) yield [[], bound];
      }
    }
    return;
  }
  if (b.kind === 'Template') {
    if (isOpen(a, env)) {
      for (const [value, e] of evaluate(b, env)) {
        for (const bound of match(a, value, e)) yield [[], bound];
      }
    } else {
      for (const [value, e] of evaluate(a, env)) {
        for (const bound of matchTemplate(b, value, e)) yield [[], bound];
      }
    }
    return;
  }
  if (a.kind === 'ArrayTerm' && b.kind === 'ArrayTerm') {
    if (a.items.length === b.items.length) yield [a.items.map((item, i) => [item, b.items[i]]), env];
    return;
  }
  if (a.kind === 'ObjectTerm' && b.kind === 'ObjectTerm') {
    yield* objectPairs(a, b, env);
    return;
  }
  for (const e of unifyTerms(a, b, env)) yield [[], e];
}

const structural = (a, b) =>
  (a.kind === 'ArrayTerm' && b.kind === 'ArrayTerm') || (a.kind === 'ObjectTerm' && b.kind === 'ObjectTerm');

// The envs unifying every pair of the queue: the first pair that can move does, a pair
// whose sides are both open waiting in the queue for a binding to reach it.
function* solvePairs(queue, env) {
  const index = queue.findIndex(([a, b]) => structural(a, b) || !isOpen(a, env) || !isOpen(b, env));
  if (index === -1) {
    if (queue.length === 0) yield env;
    return;
  }
  const [a, b] = queue[index];
  const rest = queue.filter((_, i) => i !== index);
  for (const [inner, e] of pairStep(a, b, env)) yield* solvePairs([...inner, ...rest], e);
}

const isTemplateEq = (call) =>
  call?.kind === 'Call' && call.target?.kind === 'builtin' && call.target.name === 'eq' && call.args.length === 2 &&
  (holdsTemplate(call.args[0]) || holdsTemplate(call.args[1]));

/** The `eq` intercept: a unification holding a template is solved with templates open. */
export function eqCallIntercept(call, env, next) {
  if (!isTemplateEq(call)) return next();
  return (function* unified() {
    for (const e of solvePairs([[call.args[0], call.args[1]]], env)) yield [true, e];
  })();
}

/** The `Expr` literal intercept: the same, for a body literal. */
export function eqLiteralIntercept(literal, env, next) {
  if (literal.negated || !isTemplateEq(literal.term)) return next();
  return solvePairs([[literal.term.args[0], literal.term.args[1]]], env);
}

// A function argument holding a template is matched after the body, as OPA's rewrite of a
// template in a head moves it there: the body binds the template's variables first, and the
// template then meets the argument value it stands for.
function* matchArgsDefer(patterns, values, env, index, deferred) {
  if (index === patterns.length) {
    yield [env, deferred];
    return;
  }
  const pattern = patterns[index];
  if (holdsTemplate(pattern)) {
    yield* matchArgsDefer(patterns, values, env, index + 1, [...deferred, [pattern, values[index]]]);
    return;
  }
  for (const e of match(pattern, values[index], env)) {
    yield* matchArgsDefer(patterns, values, e, index + 1, deferred);
  }
}

function* checkDeferred(deferred, index, env) {
  if (index === deferred.length) {
    yield env;
    return;
  }
  const [pattern, value] = deferred[index];
  for (const e of match(pattern, value, env)) yield* checkDeferred(deferred, index + 1, e);
}

function* deferredValues(rule, args, ctx) {
  if (rule.else !== null) {
    for (const [env] of matchArgsDefer(rule.args ?? [], args, Env.of(ctx), 0, [])) {
      yield* definitionValues(rule, env, args, anyValue);
    }
    return;
  }
  for (const [env, deferred] of matchArgsDefer(rule.args ?? [], args, Env.of(ctx), 0, [])) {
    for (const e of evalBody(rule.body, env)) {
      for (const e2 of checkDeferred(deferred, 0, e)) {
        if (rule.value === null) yield true;
        else for (const [value] of evaluate(rule.value, e2)) yield value;
      }
    }
  }
}

const fnDepths = new WeakMap();

// `run` under one more level of function-call depth in `ctx`, a cycle of calls through
// template arguments answering as OPA's recursion error rather than the stack's.
function underDepth(ctx, path, run) {
  const depth = (fnDepths.get(ctx) ?? 0) + 1;
  if (depth > 100) throw regoError(CODES.recursion, `function ${refPathText(path)} is recursive`);
  fnDepths.set(ctx, depth);
  try {
    return run();
  } finally {
    fnDepths.set(ctx, depth - 1);
  }
}

function deferredCallFunction(ruleSet, args, env) {
  return underDepth(env.ctx, ruleSet.path, () => {
    const what = `function ${refPathText(ruleSet.path)} produced conflicting values for the same inputs`;
    const value = agreedValue(ruleSet, what, env.ctx, (rule) => deferredValues(rule, args, env.ctx));
    if (value !== undefined) return [value];
    const fallback = defaultValue(ruleSet, env.ctx);
    return fallback === undefined ? [] : [fallback];
  });
}

function* argumentValues(terms, env, index, acc) {
  if (index === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [value, e] of evaluate(terms[index], env)) {
    yield* argumentValues(terms, e, index + 1, [...acc, value]);
  }
}

function* deferredCallValues(call, ruleSet, env) {
  const arity = ruleSet.rules[0]?.args?.length ?? ruleSet.default?.args?.length ?? 0;
  if (call.args.length !== arity && call.args.length !== arity + 1) return;
  const output = call.args.length === arity + 1 ? call.args[arity] : null;
  for (const [args, e] of argumentValues(call.args.slice(0, arity), env, 0, [])) {
    for (const value of deferredCallFunction(ruleSet, args, e)) {
      if (output === null) yield [value, e];
      else for (const bound of match(output, value, e)) yield [true, bound];
    }
  }
}

/** The function-call intercept: a call whose definitions take template arguments. */
export function fnCallIntercept(call, env, next) {
  if (call.target?.kind !== 'function') return next();
  const ruleSet = nodeAt(env.ctx.program.tree, call.target.path)?.rules;
  if (!ruleSet) return next();
  const templated = ruleSet.rules.some((rule) => (rule.args ?? []).some(holdsTemplate));
  return templated ? deferredCallValues(call, ruleSet, env) : next();
}
