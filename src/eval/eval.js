// The evaluation core (L005-eval): scalars, variables, refs into input,
// base data and rules, calls with their output argument, builtin errors
// strict and not, plain expressions. A Scalar is its value. A Var is its
// binding, or the `data` or `input` document when unbound. A Call goes to
// its special, its builtin, or its function rule; a builtin's error is set
// aside in the context (the call undefined) and, in strict mode, is the
// query's answer. An Expr holds for each value of its term that holds.

import { treeNodeAt } from '../compiler/modules.js';
import { catalogueEntry } from '../core/catalogue.js';
import { CODES, notImplemented, RegoError } from '../core/errors.js';
import { evaluate, match } from '../core/eval.js';
import { builtinOf, defineMatch, defineNode, ruleOf, specialOf } from '../core/registry.js';
import { equal, holds } from '../core/value.js';
import { dataAt, dataDocument, refEval } from './eval/ref.js';

/** A Scalar is its value. */
function* scalarEval(term, env) {
  yield [term.value, env];
}

/** A Var is its binding, or the `data` or `input` document when unbound. */
function* varEval(term, env) {
  if (env.isBound(term.name)) {
    yield [env.lookup(term.name), env];
    return;
  }
  if (term.name === 'data') {
    yield [dataDocument(env), env];
    return;
  }
  if (term.name === 'input' && env.ctx.input !== undefined) {
    yield [env.ctx.input, env];
  }
}

/** The envs under which the Var `term` equals `value`: bound it compares, unbound it binds (a root document compares). */
function* varMatch(term, value, env) {
  if (env.isBound(term.name)) {
    if (equal(env.lookup(term.name), value)) yield env;
    return;
  }
  if (term.name === 'data') {
    if (equal(dataDocument(env), value)) yield env;
    return;
  }
  if (term.name === 'input' && env.ctx.input !== undefined) {
    if (equal(env.ctx.input, value)) yield env;
    return;
  }
  yield env.bind(term.name, value);
}

/** The [value, env] pairs of a call's results, its output argument matched when it has one. */
function* callResults(results, outputTerm, env) {
  for (const result of results) {
    if (outputTerm === null) {
      yield [result, env];
    } else {
      for (const e2 of match(outputTerm, result, env)) yield [result, e2];
    }
  }
}

/** The [value, env] pairs of a function call: its rule entry's values, the output matched. */
function* functionCall(term, target, env) {
  const evaluator = ruleOf('function');
  if (evaluator === undefined || typeof evaluator.call !== 'function') {
    return notImplemented('L011-functions');
  }
  const node = treeNodeAt(env.ctx.program.tree, target.path);
  if (node === undefined || node.rules === null) {
    return notImplemented('L011-functions');
  }
  const firstRule = node.rules.rules[0];
  const arity = firstRule.args === null ? 0 : firstRule.args.length;
  const hasOutput = term.args.length > arity;
  const inputTerms = hasOutput ? term.args.slice(0, arity) : term.args;
  const outputTerm = hasOutput ? term.args[term.args.length - 1] : null;
  for (const [values, e] of evalArgs(inputTerms, env)) {
    yield* callResults(evaluator.call(node.rules, values, e), outputTerm, e);
  }
}

/** The [value, env] pairs of a builtin call: its implementation's values, the output matched. */
function* builtinCall(term, target, env) {
  const impl = builtinOf(target.name);
  if (impl === undefined) return notImplemented('L005-eval');
  const arity = catalogueEntry(target.name).arity;
  const hasOutput = term.args.length > arity;
  const inputTerms = hasOutput ? term.args.slice(0, arity) : term.args;
  const outputTerm = hasOutput ? term.args[term.args.length - 1] : null;
  for (const [values, e] of evalArgs(inputTerms, env)) {
    let results;
    try {
      const bctx = { name: target.name, ctx: e.ctx };
      if (impl.fn !== undefined) {
        const value = impl.fn(values, bctx);
        results = value === undefined ? [] : [value];
      } else {
        results = impl.relation(values, bctx);
      }
    } catch (err) {
      if (err instanceof RegoError && err.code !== CODES.notImplemented) {
        e.ctx.builtinErrors.push(err);
        continue;
      }
      throw err;
    }
    yield* callResults(results, outputTerm, e);
  }
}

/** The [value, env] pairs of a Call: its special, its builtin, or its function rule. */
function* callEval(term, env) {
  const target = term.target;
  if (target === null) return notImplemented('L035-type-check');
  if (target.kind === 'function') {
    yield* functionCall(term, target, env);
    return;
  }
  const special = specialOf(target.name);
  if (special !== undefined) {
    yield* special(term, env);
    return;
  }
  yield* builtinCall(term, target, env);
}

/** An Expr holds for each value of its term that holds (every value but `false`). */
function* exprEval(literal, env) {
  for (const [value, e] of evaluate(literal.term, env)) {
    if (holds(value)) yield e;
  }
}

defineNode('Scalar', scalarEval);
defineNode('Var', varEval);
defineNode('Ref', refEval);
defineNode('Call', callEval);
defineNode('Expr', exprEval);
defineMatch('Var', varMatch);

/** evalArgs(terms, env): every [values, env] of the argument terms, left to right. */
export function* evalArgs(terms, env) {
  if (terms.length === 0) {
    yield [[], env];
    return;
  }
  const [head, ...rest] = terms;
  for (const [value, e] of evaluate(head, env)) {
    for (const [values, e2] of evalArgs(rest, e)) {
      yield [[value, ...values], e2];
    }
  }
}

export { dataAt };
