// The reporting term checker for L035-type-check: checkTerm walks a term, reports its errors in
// traversal order (per ctx.mode), and returns the term's type. checkCall reports a call's own
// invalid-argument error in the right order for the call's form: an explicit call and `==` report
// the call first, then the arguments; any other infix operator reports the left argument, then the
// call, then the right argument. checkRef reports a function-as-reference error (pass 1) before its
// sub-terms. A call whose callee is unresolved has no argument check here; its undefined-function
// or shadowed error is reported by the functions stage or the locals stage.

import { CODES } from '../../core/errors.js';
import { ANY, closeType, unionOf, unify } from './ty.js';
import { argsFit, callDecl, callName, resolveRef, typeOf } from './terms.js';
import { objectType, varType } from './term-helpers.js';
import { printRef } from './print.js';

/** Report an error in the context, unless it is silent. */
export function fail(ctx, message, code = CODES.type) {
  if (ctx.mode !== 'silent') ctx.errors.push({ code, message });
}

/** Report a pass-1 error (an invalid argument or a match error): only the inference pass reports
 *  these; the undefined-reference pass walks the same terms but reports only its own errors. The
 *  merged pass reports both. */
export function failPass1(ctx, message) {
  if (ctx.mode === 'pass1' || ctx.mode === 'all') ctx.errors.push({ code: CODES.type, message });
}

/** Whether the call is to the `eq` or `equal` builtin (by its resolved target, or by its function
 *  name when unresolved). */
export function isUnifyCall(call) {
  if (call.target?.kind === 'builtin') return call.target.name === 'eq' || call.target.name === 'equal';
  return call.fn.kind === 'Ref' && call.fn.head.kind === 'Var' && call.fn.path.length === 0 &&
    (call.fn.head.name === 'eq' || call.fn.head.name === 'equal');
}

/** Whether the call is to the `assign` builtin (`:=`). */
export function isAssignCall(call) {
  if (call.target?.kind === 'builtin') return call.target.name === 'assign';
  return call.fn.kind === 'Ref' && call.fn.head.kind === 'Var' && call.fn.path.length === 0 &&
    call.fn.head.name === 'assign';
}

/** Bind the variable `name` in `env` to `type`, unifying with its current type when bound. */
export function bindVar(env, name, type) {
  if (env.has(name)) unify(env.get(name), type);
  else env.set(name, type);
}

/** A silent copy of a context: same program, tree, and table, but collecting no errors. */
export function silentCtx(ctx) {
  return { ...ctx, errors: [], mode: 'silent' };
}

/** The types of a call's arguments, computed in order by a silent check of each argument, so a
 *  variable an earlier argument binds (through an output argument) has its bound type. Two passes:
 *  the second sees the bindings the first pass made, so a variable a later argument binds is typed
 *  correctly as an earlier argument too. */
function argTypesOf(call, ctx, env) {
  const silent = silentCtx(ctx);
  call.args.map((a) => checkTerm(a, silent, env));
  return call.args.map((a) => checkTerm(a, silent, env));
}

/** Check an infix call with two arguments (other than `==`, which is call-first): the left
 *  argument's type errors come before the call's own error, but its undefined references come
 *  after it (OPA probes p4/p7/p38) — so in the merged pass the left argument is checked twice,
 *  once for type errors and once for undefined references, with the call's error between them. In
 *  a single-mode pass the left argument is checked once, as before. Returns whether the call fits
 *  and the argument types. */
function checkInfixArgs(call, ctx, env, decl) {
  const leftCtx = ctx.mode === 'all' ? { ...ctx, mode: 'pass1' } : ctx;
  const leftType = checkTerm(call.args[0], leftCtx, env);
  const rightType = typeOf(call.args[1], ctx, env);
  const fits = argsFit(decl, [leftType, rightType], call);
  if (!fits) failPass1(ctx, `${callName(call, ctx)}: invalid argument(s)`);
  if (ctx.mode === 'all') checkTerm(call.args[0], { ...ctx, mode: 'pass2' }, env);
  checkTerm(call.args[1], ctx, env);
  return { fits, fitTypes: [leftType, rightType] };
}

/** Check a call: report its own invalid-argument error in the order its form demands, check its
 *  argument terms, and bind a variable output argument to the result type when the call fits.
 *  Returns the call's type. A call with the wrong number of arguments is the modules stage's
 *  arity error, not this checker's: its arguments are still checked, but it has no fit check. */
export function checkCall(call, ctx, env, allowOut = false) {
  const decl = callDecl(call, ctx);
  if (decl === null) {
    for (const arg of call.args) checkTerm(arg, ctx, env);
    return ANY;
  }
  const arity = decl.params.length;
  const hasOut = call.args.length === arity + 1 && allowOut;
  const wrongArity = call.args.length < arity || call.args.length > arity + 1 || (call.args.length === arity + 1 && !allowOut);
  if (wrongArity) {
    for (const arg of call.args) checkTerm(arg, ctx, env);
    return ANY;
  }
  const callFirst = call.infix === null || call.infix === '==';
  let fits;
  let fitTypes;
  if (callFirst || call.args.length !== 2) {
    const argTypes = argTypesOf(call, ctx, env);
    fits = argsFit(decl, argTypes, call);
    fitTypes = argTypes;
    if (!fits) failPass1(ctx, `${callName(call, ctx)}: invalid argument(s)`);
    for (const arg of call.args) checkTerm(arg, ctx, env);
  } else {
    ({ fits, fitTypes } = checkInfixArgs(call, ctx, env, decl));
  }
  if (fits) {
    for (let i = 0; i < arity; i += 1) unify(fitTypes[i], decl.params[i]);
    if (hasOut && call.args[arity].kind === 'Var') bindVar(env, call.args[arity].name, decl.result);
  }
  return fits ? decl.result : ANY;
}

/** Check a reference: report its own function-as-reference (pass 1) or undefined-reference (pass 2)
 *  error before its sub-terms, then check the head and the segments in source order. Returns the
 *  reference's type. */
export function checkRef(ref, ctx, env) {
  const resolved = resolveRef(ref, ctx, env);
  if ((ctx.mode === 'pass1' || ctx.mode === 'all') && resolved.fnRef) {
    fail(ctx, `function ${printRef(ref)} used as reference, not called`);
  } else if ((ctx.mode === 'pass2' || ctx.mode === 'all') && resolved.undefRef) {
    fail(ctx, `undefined ref: ${printRef(ref)}`);
  }
  if (ref.head.kind === 'Call' || ref.head.kind === 'Ref') checkTerm(ref.head, ctx, env);
  else if (ref.head.kind !== 'Var') checkTerm(ref.head, ctx, env);
  for (const seg of ref.path) checkTerm(seg, ctx, env);
  return resolved.type;
}

/** The type of an object literal, checking its keys and values: a scalar key is a static field,
 *  any other key contributes a dynamic key (of type `any` when the key is not ground) and value. */
function objectTermType(term, ctx, env) {
  return objectType(term.entries, (k) => checkTerm(k, ctx, env), (v) => checkTerm(v, ctx, env));
}

/** Check a term, reporting its errors in traversal order, and return its type. */
export function checkTerm(term, ctx, env) {
  if (term === null || typeof term !== 'object') return ANY;
  switch (term.kind) {
    case 'Scalar':
      return typeOf(term, ctx, env);
    case 'Var':
      return varType(env, term.name);
    case 'Ref':
      return checkRef(term, ctx, env);
    case 'Call':
      return checkCall(term, ctx, env, false);
    case 'ArrayTerm': {
      const types = term.items.map((i) => checkTerm(i, ctx, env));
      return { kind: 'array', static: types, dynamic: null };
    }
    case 'SetTerm': {
      if (term.items.length === 0) return { kind: 'set', of: ANY, empty: true };
      const types = term.items.map((i) => checkTerm(i, ctx, env));
      return { kind: 'set', of: unionOf(types) };
    }
    case 'ObjectTerm': {
      return objectTermType(term, ctx, env);
    }
    case 'Template': {
      for (const part of term.parts) {
        if (typeof part !== 'string') checkTerm(part, ctx, env);
      }
      return { kind: 'string' };
    }
    case 'ArrayCompr': {
      const child = new Map(env);
      const type = checkTerm(term.term, ctx, child);
      return { kind: 'array', static: null, dynamic: closeType(type) };
    }
    case 'SetCompr': {
      const child = new Map(env);
      const type = checkTerm(term.term, ctx, child);
      return { kind: 'set', of: closeType(type) };
    }
    case 'ObjectCompr': {
      const child = new Map(env);
      const keyType = checkTerm(term.key, ctx, child);
      const valType = checkTerm(term.value, ctx, child);
      return { kind: 'object', static: null, dynamic: { key: closeType(keyType), value: closeType(valType) } };
    }
    default:
      return typeOf(term, ctx, env);
  }
}
