// L017-else: `else` chains on complete rules and functions (DESIGN.md
// "Rules and documents"). A definition answers with the first branch of its
// chain that gives a value: the head itself, or an `else` branch when every
// branch before it gave nothing, whether because its body never held or
// because its head term was undefined under every environment its body gave.
// A branch giving `false` has answered, and the chain stops there.
//
// The core asks this leaf for a function's chain through the `else` rule
// entry, with the caller's `accepts`: a value the caller refuses, as a bound
// output argument refuses a function's head value, counts as not given, so
// the chain goes on to a branch whose value is accepted. Complete rules are
// answered here too: a context's cache is wrapped so a complete rule set
// with a chain is computed by this leaf, with each value named by the branch
// that gave it, rather than by the complete leaf's first-branch reading.

import { settled } from './collections/reads.js';
import { agreedChainValue, definitionCandidates } from './else/chain.js';
import { placeBranches } from './else/lines.js';
import { equal } from '../core/value.js';
import { refPathText } from '../core/text.js';
import { nodeAt } from '../core/rule-tree.js';
import { defineRule } from '../core/registry.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { CODES, regoError } from '../core/errors.js';
import { Env } from '../core/env.js';
import { anyValue, headValues } from '../core/definitions.js';
import { afterStages } from '../core/compile.js';

// The [value, branch] entries of `rule`'s chain under `env`, for the core's
// chain reader and for a function definition whose head gave nothing the
// caller accepts.
function* entries(rule, env, _args, accepts = anyValue) {
  for (const entry of definitionCandidates(rule.else, [env], accepts)) {
    if (entry.error !== undefined) throw entry.error;
    yield [entry.value, entry.rule];
  }
}

// The values of `rule`'s chain under `env`: what the core's definitionValues
// asks for once the head has given no accepted value.
function* values(rule, env, args, accepts = anyValue) {
  for (const [value] of entries(rule, env, args, accepts)) yield value;
}

defineRule('else', { values, entries });
afterStages(placeBranches);

// One context's chain work: the complete rule sets being computed (a demand
// for one of them again is the recursion error), the ones already answered,
// and how deep function calls with chains are nested.
const states = new WeakMap();

function stateOf(ctx) {
  if (!states.has(ctx)) states.set(ctx, { stack: [], computed: new Set(), calls: 0 });
  return states.get(ctx);
}

// The value of a complete rule set with a chain, or its default when the
// whole chain of every definition is undefined.
function completeChainValue(rs, ctx) {
  const what = `rule ${refPathText(rs.path)} produced conflicting values`;
  const value = agreedChainValue(rs.rules, ctx, what, anyValue, () => [Env.of(ctx)]);
  if (value !== undefined || rs.default === null) return value;
  return headValues(rs.default, Env.of(ctx)).next().value;
}

const hasChain = (rs) => rs !== null && typeof rs === 'object' && rs.kind === 'complete'
  && rs.rules.some((rule) => rule.else !== null);

// A context cache that answers complete rule sets with chains itself and
// leaves every other rule set to the cache it wraps, as the partial-object
// leaf's cache does for its own kind.
class ElseCache {
  #ctx;
  #inner;

  constructor(ctx, inner) {
    this.#ctx = ctx;
    this.#inner = inner;
  }

  has(rs) {
    if (!hasChain(rs)) return this.#inner.has(rs);
    const state = stateOf(this.#ctx);
    if (state.computed.has(rs)) return true;
    const at = state.stack.indexOf(rs);
    if (at >= 0) {
      const cycle = [...state.stack.slice(at), rs].map((s) => refPathText(s.path)).join(' -> ');
      throw regoError(CODES.recursion, `rule ${refPathText(rs.path)} is recursive: ${cycle}`);
    }
    state.stack.push(rs);
    let value;
    try {
      value = completeChainValue(rs, this.#ctx);
    } finally {
      state.stack.pop();
    }
    this.set(rs, value);
    state.computed.add(rs);
    return true;
  }

  get(rs) {
    return this.#inner.get(rs);
  }

  set(rs, value) {
    this.#inner.set(rs, value);
    return this;
  }

  delete(rs) {
    stateOf(this.#ctx).computed.delete(rs);
    return this.#inner.delete(rs);
  }

  clear() {
    stateOf(this.#ctx).computed.clear();
    this.#inner.clear();
  }

  get size() {
    return this.#inner.size;
  }
}

const wrapped = new WeakSet();

function ensureCache(ctx) {
  if (wrapped.has(ctx.cache)) return;
  const cache = new ElseCache(ctx, ctx.cache);
  wrapped.add(cache);
  ctx.cache = cache;
}

intercept('node', 'Ref', (_ref, env, next) => {
  ensureCache(env.ctx);
  return next();
});

// The environments under which a definition's argument patterns match the
// argument values, each pattern in turn.
function* matchArgs(patterns, args, env, at = 0) {
  if (patterns.length !== args.length) return;
  if (at === patterns.length) {
    yield env;
    return;
  }
  for (const e of match(patterns[at], args[at], env)) yield* matchArgs(patterns, args, e, at + 1);
}

// Whether the output term of a call can take `value` under `env`: a bound
// output refuses every other value, and the chain then goes on, which is how
// `f(1, 2)` is answered by an `else` branch giving 2 when the head gives 1.
function outputAccepts(output, env) {
  if (output === null) return anyValue;
  if (output.kind === 'Scalar') return (value) => equal(value, output.value);
  if (output.kind === 'Var') {
    const bound = env.lookup(output.name);
    return bound === undefined ? anyValue : (value) => equal(value, bound);
  }
  return (value) => {
    const matches = match(output, value, env)[Symbol.iterator]();
    const step = matches.next();
    matches.return?.();
    return !step.done;
  };
}

// The value of a function with a chain on the argument values `args`, when
// the call's output term (or none) is `output`: the definitions must agree
// on a value the output accepts, and the default stands behind them as one
// more candidate the output may accept.
function functionChainValue(rs, args, env, output) {
  const state = stateOf(env.ctx);
  state.calls += 1;
  if (state.calls > 100) {
    state.calls -= 1;
    throw regoError(CODES.recursion, `function ${refPathText(rs.path)} is recursive`);
  }
  try {
    const accepts = outputAccepts(output, env);
    const what = `function ${refPathText(rs.path)} produced conflicting values for the same inputs`;
    const envsOf = (rule) => matchArgs(rule.args ?? [], args, Env.of(env.ctx));
    const value = agreedChainValue(rs.rules, env.ctx, what, accepts, envsOf);
    if (value !== undefined || rs.default === null) return value;
    const fallback = headValues(rs.default, Env.of(env.ctx)).next().value;
    return fallback !== undefined && accepts(fallback) ? fallback : undefined;
  } finally {
    state.calls -= 1;
  }
}

// Every combination of the argument terms' values, left to right.
function* argumentValues(terms, env, at = 0, acc = []) {
  if (at === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [value, e] of evaluate(terms[at], env)) {
    yield* argumentValues(terms, e, at + 1, [...acc, value]);
  }
}

function* callChainFunction(call, rs, env) {
  const arity = rs.rules[0]?.args?.length ?? rs.default?.args?.length ?? 0;
  if (call.args.length !== arity && call.args.length !== arity + 1) return;
  const output = call.args.length === arity + 1 ? call.args[arity] : null;
  for (const [args, e] of argumentValues(call.args.slice(0, arity), env)) {
    const value = functionChainValue(rs, args, e, output);
    if (value === undefined) continue;
    if (output === null) yield [settled(value), e];
    else for (const bound of match(output, value, e)) yield [true, bound];
  }
}

// A call of a function with a chain is answered here, output argument and
// all; every other call goes on as it did.
intercept('node', 'Call', (call, env, next) => {
  if (call.target?.kind !== 'function') return next();
  ensureCache(env.ctx);
  const rs = nodeAt(env.ctx.program.tree, call.target.path)?.rules;
  const chained = rs?.kind === 'function' && rs.rules.some((rule) => rule.else !== null);
  return chained ? callChainFunction(call, rs, env) : next();
});
