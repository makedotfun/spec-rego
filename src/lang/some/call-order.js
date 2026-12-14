// A call whose argument is a variable another argument's ref binds (leaf
// L022-some): `foo == input.foos[foo]`, the fixpoint OPA's safety reordering
// answers by iterating the ref first. The evaluator reads a call's arguments
// left to right, and an unbound variable yields nothing, so such a call is
// answered here with its input arguments read in the order that binds first:
// an argument holding a ref over a bare variable argument goes before it.
// Everything else about the call is the evaluator's own: the builtin's or
// function's values, an output argument matched against the result, a builtin
// error set aside unless strict.

import { catalogueEntry } from '../../core/catalogue.js';
import { CODES } from '../../core/errors.js';
import { evaluate, match } from '../../core/eval.js';
import { builtinOf, ruleOf, specialOf } from '../../core/registry.js';
import { nodeAt } from '../../core/rule-tree.js';

const CLOSURES = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr', 'Template']);

// Whether `term` holds a ref whose path or head names `name`, outside a
// comprehension: reading such a ref binds the variable by iteration.
function refBinds(term, name) {
  if (term === null || typeof term !== 'object' || CLOSURES.has(term.kind)) return false;
  if (term.kind === 'Ref') {
    const inPath = term.path.some((seg) => seg.kind === 'Var' ? seg.name === name : refBinds(seg, name));
    return inPath || (term.head.kind !== 'Var' && refBinds(term.head, name));
  }
  return Object.entries(term).some(([field, v]) => field !== 'target' && field !== 'fn'
    && (Array.isArray(v) ? v.some((item) => refBinds(item, name)) : refBinds(v, name)));
}

// The input arguments of `call` in binding order, or null when reading them
// left to right already binds every bare variable argument before its use:
// a bare variable that is unbound in `env` and that a later argument's ref
// binds is the one case that needs the order changed.
function bindingOrder(inputs, env) {
  const bare = inputs.map((arg, i) => (arg.kind === 'Var' && env.lookup(arg.name) === undefined ? i : -1));
  const needed = bare.some((i) => i >= 0
    && inputs.some((arg, j) => j > i && refBinds(arg, inputs[i].name)));
  if (!needed) return null;
  const binds = inputs.map((arg) => bare.some((i) => i >= 0 && refBinds(arg, inputs[i].name)));
  return inputs.map((_, i) => i).sort((a, b) => Number(binds[b]) - Number(binds[a]) || a - b);
}

function* readArgs(inputs, order, env, at, values) {
  if (at === order.length) {
    yield [values, env];
    return;
  }
  const i = order[at];
  for (const [value, e] of evaluate(inputs[i], env)) {
    const next = [...values];
    next[i] = value;
    yield* readArgs(inputs, order, e, at + 1, next);
  }
}

function* emit(value, output, env) {
  if (value === undefined) return;
  if (output === null) yield [value, env];
  else for (const e of match(output, value, env)) yield [true, e];
}

const isBuiltinError = (err) => err?.code === CODES.evalType || err?.code === CODES.evalBuiltin;

function* builtinValues(call, name, inputs, output, order, env) {
  const impl = builtinOf(name);
  if (impl === undefined) return;
  for (const [values, e] of readArgs(inputs, order, env, 0, [])) {
    try {
      const results = impl.fn !== undefined ? [impl.fn(values, { name, ctx: e.ctx })] : impl.relation(values, { name, ctx: e.ctx });
      for (const value of results) yield* emit(value, output, e);
    } catch (err) {
      if (!isBuiltinError(err)) throw err;
      e.ctx.builtinErrors.push(err);
      if (e.ctx.strict) throw err;
    }
  }
}

function* functionValues(call, inputs, output, order, env) {
  const ruleSet = nodeAt(env.ctx.program.tree, call.target.path)?.rules;
  const run = ruleOf('function')?.call;
  if (!ruleSet || run === undefined) return;
  for (const [values, e] of readArgs(inputs, order, env, 0, [])) {
    for (const value of run(ruleSet, values, e)) yield* emit(value, output, e);
  }
}

/**
 * The [value, env] pairs of `call` when a later argument's ref binds a bare
 * variable argument, or null when the call is the evaluator's as it stands.
 */
export function callInBindingOrder(call, env) {
  const target = call.target;
  if (target === null || target === undefined) return null;
  let arity;
  if (target.kind === 'builtin') {
    if (specialOf(target.name) !== undefined) return null;
    arity = catalogueEntry(target.name)?.arity;
  } else {
    const ruleSet = nodeAt(env.ctx.program.tree, target.path)?.rules;
    arity = ruleSet?.rules[0]?.args?.length ?? ruleSet?.default?.args?.length;
  }
  if (arity === undefined || (call.args.length !== arity && call.args.length !== arity + 1)) return null;
  const inputs = call.args.slice(0, arity);
  const order = bindingOrder(inputs, env);
  if (order === null) return null;
  const output = call.args.length === arity + 1 ? call.args[arity] : null;
  return target.kind === 'builtin'
    ? builtinValues(call, target.name, inputs, output, order, env)
    : functionValues(call, inputs, output, order, env);
}
