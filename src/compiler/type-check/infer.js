// The inference engine of L035-type-check: the type of a term, the constraints a body puts on its
// variables, and the errors a call or a unification raises. One walker serves both the fixpoint
// that infers rule and function types and the check pass that reports errors: the fixpoint hands
// it a throwaway error list, the check pass the real one. A type is only ever reported when both
// sides are ground and clearly clash; `any` — an input, a data document, an unknown ref — never
// errors. A variable's type is set by the first constraint it meets; a later one only verifies it.

import { catalogueEntry } from '../../core/catalogue.js';
import { CODES } from '../../core/errors.js';
import { dotted } from '../modules/safety.js';
import { buffered, fork } from './ctx.js';
import { isFunctionRef, refType } from './refs.js';
import { ANY, argCompatible, compatible, isAny, join, scalarType } from './types.js';
import { walkBody } from './walk.js';

const joinAll = (ts) => ts.reduce((a, t) => (a === null ? t : join(a, t)), null) ?? ANY;

/**
 * Narrow the variable `name` in `env` to `type`; false when the two clearly clash. The first
 * constraint wins: a variable typed `any` by a condition stays `any` when a call later would
 * narrow it, and a variable already narrowed only has later constraints verified against it.
 */
function constrainVar(env, name, type) {
  if (!env.has(name)) {
    env.set(name, type);
    return true;
  }
  return compatible(env.get(name), type);
}

/** Bind an array term to `type`; false on a clear clash. */
function constrainArray(term, type, env, ctx) {
  if (isAny(type)) {
    let ok = true;
    for (const t of term.items) if (!constrainTerm(t, ANY, env, ctx)) ok = false;
    return ok;
  }
  if (type.kind === 'array') {
    if (type.static !== null) {
      // Each pattern element is constrained to the array's joined element type, as OPA's arrays
      // are homogeneous: a per-index clash is a value-level unification failure, not a type error.
      const elem = joinAll(type.static);
      let ok = true;
      for (const t of term.items) if (!constrainTerm(t, elem, env, ctx)) ok = false;
      return ok;
    }
    if (type.dynamic === null) return true;
    let ok = true;
    for (const t of term.items) if (!constrainTerm(t, type.dynamic, env, ctx)) ok = false;
    return ok;
  }
  if (type.kind === 'any') return true;
  return compatible(typeOfTerm(term, env, ctx), type);
}

/** Bind a set term to `type`; false on a clear clash. */
function constrainSet(term, type, env, ctx) {
  if (isAny(type) || type.kind === 'any') return true;
  if (type.kind === 'set') {
    let ok = true;
    for (const t of term.items) if (!constrainTerm(t, type.of, env, ctx)) ok = false;
    return ok;
  }
  return compatible(typeOfTerm(term, env, ctx), type);
}

/** Bind an object term to `type`; false on a clear clash. */
function constrainObject(term, type, env, ctx) {
  if (isAny(type)) {
    let ok = true;
    for (const [, v] of term.entries) if (!constrainTerm(v, ANY, env, ctx)) ok = false;
    return ok;
  }
  if (type.kind === 'object') {
    let ok = true;
    for (const [k, v] of term.entries) {
      let vt = null;
      if (k.kind === 'Scalar' && typeof k.value === 'string' && type.static !== null) {
        const f = type.static.find((x) => x.key === k.value);
        if (f !== undefined) vt = f.value;
      }
      if (vt === null && type.dynamic !== null) vt = type.dynamic.value;
      if (vt !== null && !constrainTerm(v, vt, env, ctx)) ok = false;
    }
    return ok;
  }
  if (type.kind === 'any') return true;
  return compatible(typeOfTerm(term, env, ctx), type);
}

/** Bind a term to `type`, destructuring composites; false on a clear clash. */
export function constrainTerm(term, type, env, ctx) {
  if (term === null || term === undefined || typeof term !== 'object') return true;
  switch (term.kind) {
    case 'Var': return constrainVar(env, term.name, type);
    case 'Scalar': return compatible(scalarType(term.value), type);
    case 'ArrayTerm': return constrainArray(term, type, env, ctx);
    case 'SetTerm': return constrainSet(term, type, env, ctx);
    case 'ObjectTerm': return constrainObject(term, type, env, ctx);
    case 'Ref': {
      if (term.head.kind === 'Var' && term.head.name !== 'data' && term.head.name !== 'input'
        && !env.has(term.head.name)) env.set(term.head.name, ANY);
      return compatible(typeOfTerm(term, env, ctx), type);
    }
    default: return compatible(typeOfTerm(term, env, ctx), type);
  }
}

/** Unify `a` and `b` (the `=` operator): bind each side to the other's type; false on a clear clash. */
export function unifyTerms(a, b, env, ctx) {
  const typeA = typeOfTerm(a, env, ctx);
  const typeB = typeOfTerm(b, env, ctx);
  if (!compatible(typeA, typeB)) return false;
  const okA = a.kind === 'Call' ? compatible(typeA, typeB) : constrainTerm(a, typeB, env, ctx);
  const okB = b.kind === 'Call' ? compatible(typeB, typeA) : constrainTerm(b, typeA, env, ctx);
  return okA && okB;
}

function assignType(call, env, ctx) {
  constrainTerm(call.args[1], ANY, env, ctx);
  const rhs = typeOfTerm(call.args[1], env, ctx);
  constrainTerm(call.args[0], rhs, env, ctx);
  return { kind: 'boolean' };
}

function eqType(call, env, ctx) {
  if (!unifyTerms(call.args[0], call.args[1], env, ctx)) {
    ctx.errors.push({ code: CODES.type, message: 'match error' });
  }
  return { kind: 'boolean' };
}

/** The `in` operator: the element must occur in the collection's values, or it is a match error. */
function memberType(call, withKey, env, ctx) {
  const coll = typeOfTerm(call.args[call.args.length - 1], env, ctx);
  const elem = withKey ? call.args[1] : call.args[0];
  const elemType = typeOfTerm(elem, env, ctx);
  let values = null;
  let keys = null;
  if (coll.kind === 'array') {
    values = coll.dynamic !== null ? coll.dynamic : (coll.static !== null ? joinAll(coll.static) : ANY);
    keys = { kind: 'number' };
  } else if (coll.kind === 'set') {
    values = coll.of;
    keys = coll.of;
  } else if (coll.kind === 'object') {
    values = coll.dynamic !== null ? coll.dynamic.value
      : (coll.static !== null ? joinAll(coll.static.map((f) => f.value)) : ANY);
    keys = coll.dynamic !== null ? coll.dynamic.key : { kind: 'string' };
  }
  if (values !== null && !compatible(elemType, values)) {
    ctx.errors.push({ code: CODES.type, message: 'match error' });
  } else if (values !== null) {
    constrainTerm(elem, values, env, ctx);
  }
  if (withKey && keys !== null) constrainTerm(call.args[0], keys, env, ctx);
  return { kind: 'boolean' };
}

/**
 * Check `call`'s arguments against `decl` ({args, result}) of arity `arity`: one error per call,
 * named by `label`. Argument variables are narrowed toward the declared type; the result type is
 * returned. A top-level call may carry one extra argument, the output, checked against the result.
 */
function checkDeclCall(call, decl, arity, label, env, ctx, top, fail) {
  const argTypes = call.args.map((a) => typeOfTerm(a, env, ctx));
  const hasOut = top && call.args.length === arity + 1;
  const inputs = hasOut ? call.args.length - 1 : call.args.length;
  if (hasOut && !constrainTerm(call.args[call.args.length - 1], decl.result, env, ctx)) {
    fail(`${label}: invalid argument(s)`);
  }
  let bad = false;
  for (let i = 0; i < inputs && i < decl.args.length; i++) {
    if (!argCompatible(argTypes[i], decl.args[i])) bad = true;
    else constrainTerm(call.args[i], decl.args[i], env, ctx);
  }
  if (bad) fail(`${label}: invalid argument(s)`);
  return decl.result;
}

/**
 * A call against its declaration: a builtin's catalogue decl, or a user function's inferred
 * signature. A call that fails to resolve is not a type error here (the functions stage owns
 * it); its arguments are still checked, and its result is `any`. The call's own error goes
 * before its arguments' errors when the call is a prefix call, or an infix call whose first
 * operand is not a function ref — OPA lists the error at the earlier position first, and a
 * function ref as the first operand ties with the call, so the ref error leads there.
 */
/** A builtin call against its catalogue declaration, or a special operator. */
function builtinCallType(call, target, env, ctx, top, fail) {
  const entry = catalogueEntry(target.name);
  if (entry === undefined) {
    for (const a of call.args) typeOfTerm(a, env, ctx);
    return ANY;
  }
  if (target.name === 'assign') return assignType(call, env, ctx);
  if (target.name === 'eq') return eqType(call, env, ctx);
  if (target.name === 'equal' && top && !ctx.query) return eqType(call, env, ctx);
  if (target.name === 'internal.member_2' || target.name === 'internal.member_3') {
    return memberType(call, target.name === 'internal.member_3', env, ctx);
  }
  return checkDeclCall(call, entry.decl, entry.arity, target.name, env, ctx, top, fail);
}

function callType(call, env, ctx, top) {
  const target = call.target;
  if (target === null) {
    for (const a of call.args) typeOfTerm(a, env, ctx);
    return ANY;
  }
  const first = !ctx.checked.has(call);
  if (first) ctx.checked.add(call);
  const local = [];
  const fail = (message) => { if (first) local.push({ code: CODES.type, message }); };
  const callFirst = call.infix === null || call.infix === undefined
    || (target.kind === 'builtin' && target.name === 'equal' && !top)
    || !isFunctionRef(call.args[0], ctx);
  const useCtx = callFirst ? buffered(ctx) : ctx;
  let result = ANY;
  if (target.kind === 'builtin') {
    result = builtinCallType(call, target, env, useCtx, top, fail);
  } else {
    const sig = ctx.sigs.get(dotted(target.path));
    if (sig === undefined) {
      for (const a of call.args) typeOfTerm(a, env, useCtx);
    } else {
      result = checkDeclCall(call, { args: sig.params, result: sig.result }, sig.arity, dotted(target.path), env, useCtx, top, fail);
    }
  }
  ctx.errors.push(...local);
  if (callFirst) ctx.errors.push(...useCtx.errors);
  return result;
}

/** The type of an object term: its static fields, or a dynamic key/value pair. */
function objectTermType(term, env, ctx) {
  const fields = [];
  let dynamic = null;
  for (const [k, v] of term.entries) {
    const vt = typeOfTerm(v, env, ctx);
    if (k.kind === 'Scalar' && typeof k.value === 'string') {
      const at = fields.find((f) => f.key === k.value);
      if (at === undefined) fields.push({ key: k.value, value: vt });
      else at.value = join(at.value, vt);
    } else {
      const kt = typeOfTerm(k, env, ctx);
      dynamic = dynamic === null ? { key: kt, value: vt }
        : { key: join(dynamic.key, kt), value: join(dynamic.value, vt) };
    }
  }
  return { kind: 'object', static: fields, dynamic };
}

/** The type of a comprehension: its term in a forked env over its body. */
function comprTermType(term, env, ctx) {
  const sub = fork(env);
  walkBody(term.body, sub, ctx, typeOfTerm);
  if (term.kind === 'ArrayCompr') return { kind: 'array', static: null, dynamic: typeOfTerm(term.term, sub, ctx) };
  if (term.kind === 'SetCompr') return { kind: 'set', of: typeOfTerm(term.term, sub, ctx) };
  return { kind: 'object', static: null, dynamic: { key: typeOfTerm(term.key, sub, ctx), value: typeOfTerm(term.value, sub, ctx) } };
}

/** The type of a term in `env`: scalars and collections structurally, calls and refs by their rules. */
export function typeOfTerm(term, env, ctx, top = false) {
  if (term === null || term === undefined || typeof term !== 'object') return ANY;
  switch (term.kind) {
    case 'Scalar': return scalarType(term.value);
    case 'Var': return env.get(term.name) ?? ANY;
    case 'Ref': return refType(term, env, ctx, typeOfTerm);
    case 'Call': return callType(term, env, ctx, top);
    case 'ArrayTerm': return { kind: 'array', static: term.items.map((t) => typeOfTerm(t, env, ctx)), dynamic: null };
    case 'SetTerm': return { kind: 'set', of: joinAll(term.items.map((t) => typeOfTerm(t, env, ctx))) };
    case 'ObjectTerm': return objectTermType(term, env, ctx);
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': return comprTermType(term, env, ctx);
    case 'Template': return { kind: 'string' };
    default: return ANY;
  }
}
