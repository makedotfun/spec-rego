// L005-eval: The evaluation core (DESIGN.md "Evaluation"). Scalars yield their value; a variable yields its
// binding; a ref walks its head (data through the rule tree and the base data, input through the input document,
// another variable through its value, any other term through its values); a call runs its special, its builtin or
// its function, with one argument more than the arity matched against the output; a plain expression holds for
// each value that holds, and a call with an output argument holds however its value falls. A builtin's
// eval_type_error or eval_builtin_error is set aside in the Context (in strict mode the public API throws the
// first of them after the rows are collected); every other error stops the query at once. A call whose target the
// compiler left null is an internal error. evalArgs(terms, env) is every [values, env] of the argument terms,
// left to right; dataAt(path, env) the value at the ground data path `path`, rules evaluated, or undefined.

import { CODES, InternalError, RegoError } from '../core/errors.js';
import { evaluate, match } from '../core/eval.js';
import { catalogueEntry } from '../core/catalogue.js';
import { builtinOf, defineMatch, defineNode, ruleOf, specialOf } from '../core/registry.js';
import { equal, holds } from '../core/value.js';
import { treeNodeAt } from '../compiler/modules.js';
import { dataAt, extentOf, walkData, walkValue } from './eval/data.js';

/** A builtin error: the kind set aside in the Context instead of stopping the query. */
function isBuiltinError(e) {
  return e instanceof RegoError && (e.code === CODES.evalType || e.code === CODES.evalBuiltin);
}

/** Whether the call `call` has an output argument (one argument more than its arity). */
export function callHasOutput(call, env) {
  const target = call.target;
  if (target === null || target === undefined) return false;
  if (target.kind === 'builtin') {
    const entry = catalogueEntry(target.name);
    return entry !== undefined && call.args.length === entry.arity + 1;
  }
  const node = treeNodeAt(env.ctx.program.tree, target.path);
  if (node === null || node === undefined || node.rules === null) return false;
  const first = node.rules.rules[0];
  return first !== undefined && first.args !== null && call.args.length === first.args.length + 1;
}

/** Whether the call `call` is a special builtin (eq, assign, internal.member_2, internal.member_3). */
export function callIsSpecial(call) {
  const target = call.target;
  return target !== null && target !== undefined && target.kind === 'builtin' && specialOf(target.name) !== undefined;
}

/** evalArgs(terms, env): every [values, env] of the argument terms, left to right. */
export function* evalArgs(terms, env) {
  if (terms.length === 0) {
    yield [[], env];
    return;
  }
  const [first, ...rest] = terms;
  for (const [value, e1] of evaluate(first, env)) {
    for (const [values, e2] of evalArgs(rest, e1)) yield [[value, ...values], e2];
  }
}

/** The values a builtin call's arguments take, or the builtin error set aside when it fails. */
function* builtinCall(call, env) {
  const target = call.target;
  const entry = catalogueEntry(target.name);
  const impl = builtinOf(target.name);
  if (entry === undefined || impl === undefined) throw new InternalError(`no builtin ${target.name}`);
  const arity = entry.arity;
  const hasOutput = call.args.length === arity + 1;
  if (call.args.length !== arity && !hasOutput) throw new InternalError(`call of ${target.name} has ${call.args.length} arguments`);
  const inputArgs = hasOutput ? call.args.slice(0, arity) : call.args;
  for (const [values, e1] of evalArgs(inputArgs, env)) {
    let result;
    try {
      result = impl.fn !== undefined ? impl.fn(values, { name: target.name, ctx: env.ctx }) : impl.relation(values, { name: target.name, ctx: env.ctx });
    } catch (e) {
      if (isBuiltinError(e)) {
        env.ctx.builtinErrors.push(e);
        continue;
      }
      throw e;
    }
    if (impl.fn !== undefined) {
      if (result === undefined) continue;
      if (hasOutput) {
        for (const e2 of match(call.args[arity], result, e1)) yield [result, e2];
      } else {
        yield [result, e1];
      }
    } else {
      for (const value of result) {
        if (hasOutput) {
          for (const e2 of match(call.args[arity], value, e1)) yield [value, e2];
        } else {
          yield [value, e1];
        }
      }
    }
  }
}

/** The values a function call's arguments take, through the rule set at its path. */
function* functionCall(call, env) {
  const target = call.target;
  const node = treeNodeAt(env.ctx.program.tree, target.path);
  if (node === undefined || node.rules === null) throw new InternalError(`no function at ${target.path.join('.')}`);
  const run = ruleOf('function');
  if (run === undefined) throw new InternalError('no evaluator for rule function');
  const first = node.rules.rules[0];
  const arity = first !== undefined && first.args !== null ? first.args.length : 0;
  const hasOutput = call.args.length === arity + 1;
  if (call.args.length !== arity && !hasOutput) throw new InternalError(`call of ${target.path.join('.')} has ${call.args.length} arguments`);
  const inputArgs = hasOutput ? call.args.slice(0, arity) : call.args;
  for (const [values, e1] of evalArgs(inputArgs, env)) {
    for (const value of run(node.rules, values, e1)) {
      if (hasOutput) {
        for (const e2 of match(call.args[arity], value, e1)) yield [value, e2];
      } else {
        yield [value, e1];
      }
    }
  }
}

/** The Call evaluator: a special, a builtin, or a function, with its output argument matched. */
function* evalCall(call, env) {
  const target = call.target;
  if (target === null || target === undefined) throw new InternalError('call has no target');
  if (target.kind === 'builtin' && specialOf(target.name) !== undefined) {
    for (const e of specialOf(target.name)(call, env)) yield [true, e];
    return;
  }
  if (target.kind === 'builtin') {
    yield* builtinCall(call, env);
    return;
  }
  yield* functionCall(call, env);
}

/** The Ref evaluator: its head, then its path walked into the head's value. */
function* evalRef(ref, env) {
  const head = ref.head;
  if (head.kind === 'Var' && head.name === 'data') {
    yield* walkData(ref.path, env);
    return;
  }
  if (head.kind === 'Var' && head.name === 'input') {
    if (env.ctx.input !== undefined) yield* walkValue(env.ctx.input, ref.path, env);
    return;
  }
  if (head.kind === 'Var') {
    const value = env.lookup(head.name);
    if (value !== undefined) yield* walkValue(value, ref.path, env);
    return;
  }
  for (const [value, e1] of evaluate(head, env)) yield* walkValue(value, ref.path, e1);
}

/** The Expr evaluator: the envs under which the expression holds (a call with an output argument always holds). */
function* evalExpr(literal, env) {
  const term = literal.term;
  const always = term.kind === 'Call' && (callHasOutput(term, env) || callIsSpecial(term));
  for (const [value, e] of evaluate(term, env)) {
    if (always || holds(value)) yield e;
  }
}

defineNode('Scalar', function* (node, env) {
  yield [node.value, env];
});
defineNode('Var', function* (node, env) {
  const value = env.lookup(node.name);
  if (value !== undefined) yield [value, env];
});
defineNode('Ref', evalRef);
defineNode('Call', evalCall);
defineNode('Expr', evalExpr);
defineMatch('Var', function* (node, value, env) {
  const bound = env.lookup(node.name);
  if (bound === undefined) yield env.bind(node.name, value);
  else if (equal(bound, value)) yield env;
});

export { dataAt, extentOf };
