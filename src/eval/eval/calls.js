import { evaluate, match } from '../../core/eval.js';
import { builtinOf, specialOf, ruleOf } from '../../core/registry.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { CODES, RegoError, InternalError } from '../../core/errors.js';
import { treeNodeAt } from '../../compiler/modules.js';

export function* evalArgs(terms, env, from = 0, values = []) {
  if (from === terms.length) { yield [values, env]; return; }
  for (const [value, e] of evaluate(terms[from], env)) yield* evalArgs(terms, e, from + 1, [...values, value]);
}

function* results(target, args, env) {
  if (target.kind === 'function') {
    const set = treeNodeAt(env.ctx.program.tree, target.path).rules;
    const entry = ruleOf('function');
    yield* (typeof entry === 'function' ? entry(set, args, env) : entry.call(set, args, env));
    return;
  }
  const impl = builtinOf(target.name);
  if (!impl) throw new InternalError(`no builtin ${target.name}`);
  try {
    const bctx = { name: target.name, ctx: env.ctx };
    if (impl.relation) yield* impl.relation(args, bctx);
    else {
      const value = impl.fn(args, bctx);
      if (value !== undefined) yield value;
    }
  } catch (error) {
    if (!(error instanceof RegoError) || ![CODES.evalType, CODES.evalBuiltin].includes(error.code)) throw error;
    env.ctx.builtinErrors.push(error);
  }
}

export function* evalCall(call, env) {
  const target = call.target;
  if (!target) throw new InternalError('unresolved call target');
  const special = target.kind === 'builtin' ? specialOf(target.name) : null;
  if (special) {
    for (const e of special(call, env)) yield [true, e];
    return;
  }
  const arity = target.kind === 'builtin' ? catalogueEntry(target.name).arity
    : treeNodeAt(env.ctx.program.tree, target.path).rules.rules[0].args.length;
  const output = call.args.length === arity + 1 ? call.args.at(-1) : null;
  for (const [args, e] of evalArgs(call.args.slice(0, arity), env)) {
    for (const value of results(target, args, e)) {
      if (output) { for (const next of match(output, value, e)) yield [true, next]; }
      else yield [value, e];
    }
  }
}
