// Evaluating a call whose later operand binds a variable an earlier operand reads
// (`foo == input.foos[foo]`, a `some` local read before the ref that binds it). OPA's
// compiler hoists the dynamic ref in front of the call, so the ref iterates and binds
// `foo` before `equal` reads it; the evaluation core here reads operands left to
// right, where the unbound `foo` yields nothing. When an operand needs a variable
// that is unbound where the call stands and a later operand binds it (a variable in a
// ref's path, an output argument, a unification pattern), the operands are evaluated
// in an order that binds first and the call is then made on their values. Every other
// call is left to the evaluator behind this one.

import { treeNodeAt } from '../../compiler/modules.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { evaluate } from '../../core/eval.js';

const CLOSURES = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const SPECIALS = new Set(['eq', 'assign', 'internal.member_2', 'internal.member_3']);
const ROOTS = new Set(['data', 'input']);

// The variables a pattern binds when matched against a known value.
function patternVars(term, out) {
  if (term.kind === 'Var') out.add(term.name);
  else if (term.kind === 'ArrayTerm') for (const item of term.items) patternVars(item, out);
  else if (term.kind === 'ObjectTerm') for (const [, value] of term.entries) patternVars(value, out);
}

// The variables declared by the literals of a comprehension body, whose head and body
// read them as its own: `some` variables, `some … in` patterns, `:=` targets.
function declaredIn(body, out) {
  for (const lit of body) {
    if (lit.kind === 'Some') for (const v of lit.vars) out.add(v.name);
    else if (lit.kind === 'SomeIn') {
      if (lit.key) patternVars(lit.key, out);
      patternVars(lit.value, out);
    } else if (lit.kind === 'Expr' && lit.term.kind === 'Call'
      && lit.term.target?.name === 'assign' && lit.term.args.length === 2) {
      patternVars(lit.term.args[0], out);
    }
  }
}

// The operand terms of a call and its output term (null when it has none), or null
// when the call is no plain builtin or function call this ordering may touch.
function operandsOf(call, env) {
  if (call.target === null || call.target === undefined) return null;
  let arity;
  if (call.target.kind === 'builtin') {
    if (SPECIALS.has(call.target.name)) return null;
    arity = catalogueEntry(call.target.name)?.arity;
  } else if (call.target.kind === 'function') {
    const ruleSet = treeNodeAt(env.ctx.program.tree, call.target.path)?.rules;
    arity = ruleSet?.rules[0]?.args?.length ?? ruleSet?.default?.args?.length;
  }
  if (arity === undefined) return null;
  if (call.args.length === arity) return { operands: call.args, output: null };
  if (call.args.length === arity + 1) return { operands: call.args.slice(0, arity), output: call.args[arity] };
  return null;
}

// Adds to `req` the variables evaluating `term` reads already bound, and to `bind`
// the variables evaluating it may bind: a ref path's variables iterate, an output
// argument and a unification pattern bind, a comprehension binds nothing outside it.
function analyze(term, req, bind) {
  if (term === null || term === undefined) return;
  if (term.kind === 'Var') req.add(term.name);
  else if (term.kind === 'Ref') {
    if (term.head.kind === 'Var') {
      if (!ROOTS.has(term.head.name)) req.add(term.head.name);
    } else analyze(term.head, req, bind);
    for (const seg of term.path) {
      if (seg.kind === 'Var') bind.add(seg.name);
      else analyze(seg, req, bind);
    }
  } else if (term.kind === 'Call') analyzeCall(term, req, bind);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) analyze(item, req, bind);
  } else if (term.kind === 'ObjectTerm') {
    for (const [key, value] of term.entries) {
      analyze(key, req, bind);
      analyze(value, req, bind);
    }
  } else if (CLOSURES.has(term.kind)) analyzeClosure(term, req);
  else if (term.kind === 'Template') {
    for (const part of term.parts) if (typeof part !== 'string') analyze(part, req, bind);
  }
}

function analyzeCall(call, req, bind) {
  const name = call.target?.kind === 'builtin' ? call.target.name : null;
  if (name === 'eq' && call.args.length === 2) {
    for (const arg of call.args) {
      if (arg.kind === 'Var' || arg.kind === 'ArrayTerm' || arg.kind === 'ObjectTerm') patternVars(arg, bind);
      else analyze(arg, req, bind);
    }
    return;
  }
  if (name === 'assign' && call.args.length === 2) {
    patternVars(call.args[0], bind);
    analyze(call.args[1], req, bind);
    return;
  }
  const arity = name === null ? undefined : catalogueEntry(name)?.arity;
  const operands = arity !== undefined && call.args.length === arity + 1 ? call.args.slice(0, arity) : call.args;
  for (const arg of operands) analyze(arg, req, bind);
  if (operands.length < call.args.length) patternVars(call.args[arity], bind);
}

function analyzeClosure(term, req) {
  const own = new Set();
  declaredIn(term.body, own);
  const innerReq = new Set();
  const innerBind = new Set();
  const heads = term.kind === 'ObjectCompr' ? [term.key, term.value] : [term.term];
  for (const head of heads) analyze(head, innerReq, innerBind);
  for (const lit of term.body) {
    if (lit.kind === 'Expr') analyze(lit.term, innerReq, innerBind);
    else if (lit.kind === 'SomeIn') analyze(lit.domain, innerReq, innerBind);
  }
  for (const name of innerReq) if (!own.has(name) && !innerBind.has(name)) req.add(name);
}

// The order to evaluate `operands` in under `env`, or null to leave the call as it
// is: an order exists only when an operand reads a variable unbound in `env` that a
// later operand binds, and it binds before it reads wherever it can.
function orderOf(operands, env) {
  const analyses = operands.map((term) => {
    const req = new Set();
    const bind = new Set();
    analyze(term, req, bind);
    return { req, bind };
  });
  const needed = analyses.some(({ req }, i) => [...req].some(
    (name) => !env.isBound(name) && analyses.some(({ bind }, j) => j > i && bind.has(name)),
  ));
  if (!needed) return null;
  const bound = new Set(env.names());
  const remaining = operands.map((_, i) => i);
  const order = [];
  while (remaining.length > 0) {
    let pick = remaining.findIndex((i) => [...analyses[i].req].every((name) => bound.has(name)));
    if (pick === -1) pick = 0;
    const [index] = remaining.splice(pick, 1);
    order.push(index);
    for (const name of analyses[index].bind) bound.add(name);
  }
  return order.every((index, i) => index === i) ? null : order;
}

function* evaluateOrdered(call, operands, output, order, env) {
  const values = new Array(operands.length);
  function* step(at, e) {
    if (at === order.length) {
      const args = operands.map((term, i) => ({ kind: 'Scalar', text: term.text, value: values[i] }));
      if (output !== null) args.push(output);
      yield* evaluate({ ...call, args }, e);
      return;
    }
    const index = order[at];
    for (const [value, next] of evaluate(operands[index], e)) {
      values[index] = value;
      yield* step(at + 1, next);
    }
  }
  yield* step(0, env);
}

/** The call `call` under `env`, operands reordered when a later one binds first. */
export function evalCall(call, env, next) {
  const split = operandsOf(call, env);
  if (split === null || split.operands.length < 2) return next();
  const order = orderOf(split.operands, env);
  if (order === null) return next();
  return evaluateOrdered(call, split.operands, split.output, order, env);
}
