// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents").
//
// Each branch in `rule.else -> ...` runs only when the branch before it yields no accepted value
// (either its body fails or its value expression is undefined / rejected by a function call's output
// constraint). Complete rules resolve dependencies iteratively via a DeferredRule worklist and report
// conflicts against the exact branch line where each conflicting value originates.

import { anyValue, defaultValue } from '../core/definitions.js';
import { Env } from '../core/env.js';
import { CODES, InternalError, RegoError, regoError } from '../core/errors.js';
import { evalLiteral, evaluate, intercept, match } from '../core/eval.js';
import { defineRule, ruleOf } from '../core/registry.js';
import { nodeAt } from '../core/rule-tree.js';
import { argumentValues, conflictError, matchAll } from '../core/rule-values.js';
import { refPathText } from '../core/text.js';
import { equal } from '../core/value.js';

const stacks = new WeakMap();
const depths = new WeakMap();
const MAX_FN_DEPTH = 100;

class DeferredRule {
  constructor(target) {
    this.target = target;
  }
}

function handleBuiltinErr(err, guardCtx) {
  const recoverable = guardCtx !== null && err instanceof RegoError
    && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
  if (!recoverable) throw err;
  guardCtx.builtinErrors.push(err);
  if (guardCtx.strict) throw err;
}

// Consumes an evaluator iterable, treating recoverable non-strict builtin/type errors as that branch
// attempt yielding no further results so remaining outer bindings keep running.
function* safeStep(iterable, guardCtx) {
  const it = iterable[Symbol.iterator]();
  try {
    while (true) {
      let step;
      try {
        step = it.next();
      } catch (err) {
        handleBuiltinErr(err, guardCtx);
        return;
      }
      if (step.done) return;
      yield step.value;
    }
  } finally {
    it.return?.();
  }
}

function* evalBranchBody(body, env, guardCtx, from = 0) {
  if (from === body.length) {
    yield env;
    return;
  }
  for (const e of safeStep(evalLiteral(body[from], env), guardCtx)) {
    yield* evalBranchBody(body, e, guardCtx, from + 1);
  }
}

// Yields one branch's head values lazily so constant-head early exit stops at the first binding,
// isolating per-binding non-strict builtin errors from sibling bindings.
function* runBranch(branch, env, guardCtx) {
  for (const bodyEnv of evalBranchBody(branch.body, env, guardCtx)) {
    if (branch.value === null) {
      yield true;
    } else {
      for (const [val] of safeStep(evaluate(branch.value, bodyEnv), guardCtx)) yield val;
    }
  }
}

function lineOffset(source, targetLine) {
  if (typeof source !== 'string' || !Number.isInteger(targetLine) || targetLine <= 1) return 0;
  let pos = 0;
  for (let line = 1; line < targetLine; line += 1) {
    const nl = source.indexOf('\n', pos);
    if (nl < 0) return source.length;
    pos = nl + 1;
  }
  return pos;
}

function lineNumberAt(source, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) if (source.charCodeAt(i) === 10) line += 1;
  return line;
}

// Walks a root rule's else chain in source order so even identically spelled else branches across
// separate rules resolve to their true line numbers in conflict errors.
function taggedChain(root, program) {
  const source = program?.modules?.[root.module]?.text;
  let cursor = lineOffset(source, root.line);
  const out = [root];
  for (let b = root.else; b !== null; b = b.else) {
    if (Number.isInteger(b.line) || typeof source !== 'string' || typeof b.text !== 'string') {
      out.push(b);
      continue;
    }
    const at = source.indexOf(b.text, cursor);
    if (at < 0) {
      out.push(b);
      continue;
    }
    out.push({ ...b, line: lineNumberAt(source, at) });
    cursor = at + b.text.length;
  }
  return out;
}

function* chainBranchEntries(chain, env, accepts, guardCtx) {
  for (const branch of chain) {
    let defined = false;
    for (const val of runBranch(branch, env, guardCtx)) {
      if (!accepts(val)) continue;
      defined = true;
      yield [val, branch];
    }
    if (defined) return;
  }
}

function* elseEntries(rule, env, _args = null, accepts = anyValue) {
  const chain = taggedChain(rule, env.ctx.program).slice(1);
  yield* chainBranchEntries(chain, env, accepts, env.ctx);
}

function* elseValues(rule, env, args = null, accepts = anyValue) {
  for (const [val] of elseEntries(rule, env, args, accepts)) yield val;
}

function constantOf(term) {
  if (term === null) return true;
  return term.kind === 'Scalar' ? term.value : undefined;
}

function settledByFirst(rules) {
  const first = constantOf(rules[0]?.value ?? null);
  const same = (r) => {
    const own = constantOf(r.value);
    return own !== undefined && equal(own, first) && (r.else === null || same(r.else));
  };
  return first !== undefined && rules.every(same);
}

function resolveAgreed(rs, ctx, msg, valuesOf) {
  const early = settledByFirst(rs.rules);
  let agreed;
  for (const rule of rs.rules) {
    for (const [value] of valuesOf(rule)) {
      if (early) return value;
      if (agreed === undefined) agreed = value;
      else if (!equal(value, agreed)) throw conflictError(rs, ctx, msg, valuesOf);
    }
  }
  return agreed;
}

function computeComplete(rs, ctx) {
  const msg = `rule ${refPathText(rs.path)} produced conflicting values`;
  const valuesOf = (r) => chainBranchEntries(taggedChain(r, ctx.program), Env.of(ctx), anyValue, ctx);
  return resolveAgreed(rs, ctx, msg, valuesOf);
}

function resolveDeferred(queue, target) {
  const loopIdx = queue.indexOf(target);
  if (loopIdx < 0) {
    queue.push(target);
    return;
  }
  const trace = [...queue.slice(loopIdx), target].map((item) => refPathText(item.path)).join(' -> ');
  throw regoError(CODES.recursion, `rule ${refPathText(target.path)} is recursive: ${trace}`);
}

function completeWithElse(rs, ctx) {
  let state = stacks.get(ctx);
  if (state === undefined) {
    state = { busy: false, resolved: new Set() };
    stacks.set(ctx, state);
  }
  if (state.busy) throw new DeferredRule(rs);
  state.busy = true;
  const queue = [rs];
  try {
    while (queue.length > 0) {
      const current = queue[queue.length - 1];
      if (state.resolved.has(current)) {
        queue.pop();
      } else {
        try {
          ctx.cache.set(current, computeComplete(current, ctx));
          state.resolved.add(current);
          queue.pop();
        } catch (err) {
          if (!(err instanceof DeferredRule)) throw err;
          resolveDeferred(queue, err.target);
        }
      }
    }
  } finally {
    state.busy = false;
  }
  return ctx.cache.get(rs);
}

function callElseFunction(ruleSet, args, env, accepts = anyValue) {
  const { ctx } = env;
  const depth = (depths.get(ctx) ?? 0) + 1;
  if (depth > MAX_FN_DEPTH) throw regoError(CODES.recursion, `function ${refPathText(ruleSet.path)} is recursive`);
  depths.set(ctx, depth);
  try {
    const msg = `function ${refPathText(ruleSet.path)} produced conflicting values for the same inputs`;
    const valuesOf = (rule) => {
      const chain = taggedChain(rule, ctx.program);
      return (function* () {
        for (const matched of matchAll(rule.args ?? [], args, 0, Env.of(ctx))) {
          yield* chainBranchEntries(chain, matched, accepts, ctx);
        }
      })();
    };
    const agreed = resolveAgreed(ruleSet, ctx, msg, valuesOf);
    const answer = agreed === undefined ? defaultValue(ruleSet, ctx) : agreed;
    return answer === undefined ? [] : [answer];
  } finally {
    depths.set(ctx, depth - 1);
  }
}

function* evalElseFnCall(call, ruleSet, env) {
  const arity = ruleSet.rules[0]?.args?.length ?? ruleSet.default?.args?.length ?? 0;
  if (call.args.length !== arity && call.args.length !== arity + 1) return;
  const output = call.args.length === arity + 1 ? call.args[arity] : null;
  for (const [args, e] of argumentValues(call.args.slice(0, arity), env)) {
    const accepts = output === null ? anyValue : (v) => !match(output, v, e).next().done;
    for (const value of callElseFunction(ruleSet, args, e, accepts)) {
      if (output === null) yield [value, e];
      else for (const bound of match(output, value, e)) yield [true, bound];
    }
  }
}

defineRule('else', { values: elseValues, entries: elseEntries });

const completeRule = ruleOf('complete');
if (!completeRule || typeof completeRule !== 'object') {
  throw new InternalError('L017-else requires L007-complete');
}
completeRule.value = completeWithElse;

const fnRule = ruleOf('function');
if (!fnRule || typeof fnRule !== 'object' || typeof fnRule.call !== 'function') {
  throw new InternalError('L017-else requires L011-functions');
}
const baseCall = fnRule.call;
fnRule.call = (ruleSet, args, env) => (ruleSet.rules.some((r) => r.else !== null)
  ? callElseFunction(ruleSet, args, env)
  : baseCall(ruleSet, args, env));

intercept('node', 'Call', (call, env, next) => {
  if (call.target?.kind !== 'function') return next();
  const ruleSet = nodeAt(env.ctx.program.tree, call.target.path)?.rules;
  return ruleSet && ruleSet.rules.some((r) => r.else !== null)
    ? evalElseFnCall(call, ruleSet, env)
    : next();
});
