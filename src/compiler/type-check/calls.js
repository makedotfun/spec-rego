// Call checking (L035-type-check): a call's arity and its arguments against the callee's declared type.
// A builtin's declared type comes from the catalogue; a user function's from the fixpoint. `eq` and `equal`
// unify their operands (a "match error" when they cannot be one value) and bind both sides to the unified
// type; `in` unifies the element with the collection's element type the same way; `!=` is a distinct builtin
// whose operands are never unified. `top` is true for an Expr literal's term, the one place an output
// argument is allowed.

import { catalogueEntry } from '../../core/catalogue.js';
import { CODES } from '../../core/errors.js';
import { refPathText } from '../../core/text.js';
import { inferTerm } from './engine.js';
import { bindPattern, refinePattern } from './patterns.js';
import { refTextOf, dottedNameOf } from './reftext.js';
import { ANY, BOOL_T, NUM_T, STR_T, checkArg, unionOf, unify } from './unify.js';

/** Check `argTypes` against `wants` (declared param types), refining `args` in `env`; false on the
 * first failure, pushing `<label>: invalid argument(s)`. */
function checkArgList(argTypes, args, wants, label, env, ctx) {
  for (let i = 0; i < wants.length; i++) {
    const want = wants[i];
    if (want.kind === 'any' && want.of.length === 0) continue;
    const u = checkArg(argTypes[i], want);
    if (u === null) {
      ctx.errors.push({ code: CODES.type, message: `${label}: invalid argument(s)` });
      return false;
    }
    refinePattern(args[i], u, env);
  }
  return true;
}

/** Check the output argument `out` against `result`, binding it; false on failure. An output var already
 * bound keeps its type (see refinePattern): only an unbound one takes the result type. */
function checkOutput(out, result, label, env, ctx) {
  const outType = inferTerm(out, env, ctx);
  const u = checkArg(outType, result);
  if (u === null) {
    ctx.errors.push({ code: CODES.type, message: `${label}: invalid argument(s)` });
    return false;
  }
  refinePattern(out, u, env);
  return true;
}

/** `eq` / `equal`: the operands must unify, and both bind to the unified type. A var already bound keeps
 * its type (see refinePattern): only an unbound one takes the unified type. */
function checkEq(argTypes, args, env, ctx) {
  const u = unify(argTypes[0], argTypes[1]);
  if (u === null) {
    ctx.errors.push({ code: CODES.type, message: 'match error' });
    return false;
  }
  refinePattern(args[0], u, env);
  refinePattern(args[1], u, env);
  return true;
}

/** The element type of the collection `coll` for `in`, or null when it has none. */
function memberElem(coll) {
  if (coll.kind === 'array') return coll.static !== null ? unionOf(coll.static) : coll.dynamic;
  if (coll.kind === 'set') return coll.of;
  if (coll.kind === 'object') {
    if (coll.static !== null) return unionOf(coll.static.map((f) => f.value));
    return coll.dynamic !== null ? coll.dynamic.value : null;
  }
  return null;
}

/** `in` (`internal.member_2`): the element must match the collection's element type. */
function checkMember2(argTypes, ctx) {
  const collElem = memberElem(argTypes[1]);
  if (collElem !== null && unify(argTypes[0], collElem) === null) {
    ctx.errors.push({ code: CODES.type, message: 'match error' });
    return false;
  }
  return true;
}

/** `k, v in x` (`internal.member_3`): the key and value must match the collection's. */
function checkMember3(argTypes, ctx) {
  const keyT = argTypes[0];
  const valT = argTypes[1];
  const coll = argTypes[2];
  let bad = false;
  if (coll.kind === 'array') {
    const elem = coll.static !== null ? unionOf(coll.static) : coll.dynamic;
    bad = unify(keyT, NUM_T) === null || unify(valT, elem) === null;
  } else if (coll.kind === 'set') {
    bad = unify(keyT, coll.of) === null || unify(valT, coll.of) === null;
  } else if (coll.kind === 'object') {
    const values = (coll.static ?? []).map((f) => f.value);
    if (coll.dynamic !== null) values.push(coll.dynamic.value);
    bad = unify(keyT, STR_T) === null || unify(valT, unionOf(values)) === null;
  }
  if (bad) ctx.errors.push({ code: CODES.type, message: 'match error' });
  return !bad;
}

/** A builtin call: arity, then its special form or its declared argument types. */
function checkBuiltinCall(call, target, args, env, ctx, top) {
  const entry = catalogueEntry(target.name);
  if (entry === undefined) return ANY;
  const decl = entry.decl;
  const arity = decl.args.length;
  const given = args.length;
  if (given > (top ? arity + 1 : arity) || given < arity) {
    ctx.errors.push({ code: CODES.type, message: `${target.name}: arity mismatch` });
    return decl.result;
  }
  const argTypes = args.slice(0, arity).map((a) => inferTerm(a, env, ctx));
  if (target.name === 'eq' || target.name === 'equal') {
    checkEq(argTypes, args, env, ctx);
    return BOOL_T;
  }
  if (target.name === 'internal.member_2') {
    checkMember2(argTypes, ctx);
    return BOOL_T;
  }
  if (target.name === 'internal.member_3') {
    checkMember3(argTypes, ctx);
    return BOOL_T;
  }
  if (!checkArgList(argTypes, args, decl.args, target.name, env, ctx)) return decl.result;
  if (target.name === 'assign') {
    bindPattern(args[0], argTypes[1], env);
    return BOOL_T;
  }
  if (given === arity + 1) checkOutput(args[arity], decl.result, target.name, env, ctx);
  return decl.result;
}

/** A user-function call: arity, then its argument and output types from the fixpoint. */
function checkUserCall(call, target, args, env, ctx, top) {
  const fpath = refPathText(target.path);
  const ftype = ctx.funcTypes.get(fpath);
  if (ftype === undefined) return ANY;
  const arity = ftype.args.length;
  const given = args.length;
  if (given > (top ? arity + 1 : arity) || given < arity) {
    const msg = ctx.inQuery === true
      ? `${fpath}: arity mismatch`
      : `function ${fpath} has arity ${arity}, got ${given} arguments`;
    ctx.errors.push({ code: CODES.type, message: msg });
    return ftype.result;
  }
  const argTypes = args.slice(0, arity).map((a) => inferTerm(a, env, ctx));
  if (!checkArgList(argTypes, args, ftype.args, fpath, env, ctx)) return ftype.result;
  if (given === arity + 1) checkOutput(args[arity], ftype.result, fpath, env, ctx);
  return ftype.result;
}

/** Check the call `call` in `env` and return its result type. `top` is true for an Expr literal's term. */
export function checkCall(call, env, ctx, top) {
  const target = call.target;
  if (target === null || target === undefined) {
    const name = dottedNameOf(call.fn) ?? (call.fn.kind === 'Ref' ? refTextOf(call.fn) : (call.fn.text ?? ''));
    ctx.errors.push({ code: CODES.type, message: `undefined function ${name}` });
    return ANY;
  }
  if (target.kind === 'builtin') return checkBuiltinCall(call, target, call.args, env, ctx, top);
  return checkUserCall(call, target, call.args, env, ctx, top);
}
