// Pure type computation for L035-type-check (DESIGN.md "types" stage): the type of a term, the
// resolution of a reference, and the type of a package node. Nothing here reports an error: a call
// whose arguments do not fit its declaration has result type `any`, a reference to a function has
// type `fn`, and an undefined reference has type `any`. The reporting checker in check-term.js
// builds on these. Type objects come from ty.js; declarations from the catalogue; printing from
// print.js; small term helpers from term-helpers.js. `typeOf` and `resolveRef` are mutually
// recursive, so they live in this one file.

import { catalogueEntry } from '../../core/catalogue.js';
import { isNumber, typeName } from '../../core/value.js';
import { nodeAt } from '../modules/safety.js';
import { ANY, FN, closeType, isAny, isFn, isTvar, overlaps, resolve, unify, unionOf } from './ty.js';
import { printRef } from './print.js';
import { objectType, scalarKey, varType } from './term-helpers.js';
import { packageType } from './packages.js';

/** The result of indexing the value type `cur` with the reference segment `seg`: the indexed type
 *  and whether the index is defined. A variable segment is checked by type only, never by value. */
function indexStep(cur, seg, ctx, env) {
  const t = resolve(cur);
  if (isAny(t) && t.of.length === 0) return { type: ANY, ok: true };
  if (t.kind === 'tvar') return { type: ANY, ok: true };
  if (t.kind === 'any') {
    const out = [];
    let ok = false;
    for (const m of t.of) {
      const step = indexStep(m, seg, ctx, env);
      if (step.ok) {
        ok = true;
        out.push(step.type);
      }
    }
    return { type: ok ? unionOf(out) : ANY, ok };
  }
  const segType = typeOf(seg, ctx, env);
  if (t.kind === 'array') return indexArray(t, seg, segType);
  if (t.kind === 'set') return indexSet(t, seg, segType);
  if (t.kind === 'object') return indexObject(t, seg, segType);
  return { type: ANY, ok: false };
}

/** Index an array type: a static tuple needs a plain-integer segment in range; a dynamic array
 *  needs a number segment. A variable segment is checked by type only. */
function indexArray(t, seg, segType) {
  const isGround = seg.kind === 'Scalar';
  if (t.static !== null) {
    if (isGround && isNumber(seg.value) && /^\d+$/.test(seg.text ?? '')) {
      const i = Number(seg.text);
      return i < t.static.length ? { type: t.static[i], ok: true } : { type: ANY, ok: false };
    }
    if (!isGround) {
      if (overlaps(segType, { kind: 'number' })) return { type: unionOf(t.static), ok: true };
      return { type: ANY, ok: false };
    }
    return { type: ANY, ok: false };
  }
  return overlaps(segType, { kind: 'number' }) ? { type: t.dynamic, ok: true } : { type: ANY, ok: false };
}

/** Index a set type: the segment must overlap the element type. An empty set has no elements: a
 *  scalar segment names a value that cannot be in it, while a variable segment (checked by type
 *  only) is fine. A set of objects with a dynamic key also admits a reference into the elements'
 *  dynamic part (`q.a` on `q := {x: 1}`, x a variable, is the "a" field of the object elements —
 *  OPA probes): the result is the dynamic value type, marked open so a further ground reference
 *  into it is valid. A set of objects with only static keys does not admit it. */
function indexSet(t, seg, segType) {
  if (t.empty === true) {
    return seg.kind === 'Scalar' ? { type: ANY, ok: false } : { type: t.of, ok: true };
  }
  if (overlaps(segType, t.of)) return { type: t.of, ok: true };
  const dyn = dynamicPartOf(t.of);
  if (dyn !== null && overlaps(segType, dyn.key)) {
    const value = dyn.value;
    return { type: value.kind === 'object' ? { ...value, open: true } : value, ok: true };
  }
  return { type: ANY, ok: false };
}

/** The dynamic part of a type, if it is (or, for a union, any member is) an object with one. */
function dynamicPartOf(t) {
  const r = resolve(t);
  if (r.kind === 'object' && r.dynamic !== null) return r.dynamic;
  if (r.kind === 'any' && r.of.length > 0) {
    const parts = r.of.map(dynamicPartOf).filter((d) => d !== null);
    if (parts.length === 0) return null;
    return { key: unionOf(parts.map((d) => d.key)), value: unionOf(parts.map((d) => d.value)) };
  }
  return null;
}

/** Index an object type: a ground segment hits a static field, or — only for an open object (a
 *  package, or a purely dynamic partial-object rule) — the dynamic part. A variable segment may
 *  name any key, so it is covered by the dynamic part and by the static fields' value union. An
 *  object literal's dynamic keys never admit a ground reference, even when the key variable is
 *  bound to that very key (OPA probes p4/p6/p7/p34). */
function indexObject(t, seg, segType) {
  const isGround = seg.kind === 'Scalar';
  if (isGround && t.static !== null) {
    const field = t.static.find((f) => f.key === scalarKey(seg.value));
    if (field) return { type: field.value, ok: true };
  }
  const out = [];
  let ok = false;
  if (!isGround && t.static !== null && t.static.length > 0 && overlaps(segType, { kind: 'string' })) {
    out.push(...t.static.map((f) => f.value));
    ok = true;
  }
  if (t.dynamic !== null) {
    const dynCoversGround = t.static === null || t.open === true;
    if ((!isGround || dynCoversGround) && overlaps(segType, t.dynamic.key)) {
      out.push(t.dynamic.value);
      ok = true;
    }
  }
  return { type: ok ? unionOf(out) : ANY, ok };
}

function refBaseType(head, ctx, env) {
  if (head.kind === 'Var') {
    if (head.name === 'input') return ANY;
    if (head.name === 'data') return packageType(ctx.tree, ctx);
    if (env.has(head.name)) return env.get(head.name);
    return ANY;
  }
  if (head.kind === 'Ref') return resolveRef(head, ctx, env).type;
  return typeOf(head, ctx, env);
}

/** The pure resolution of a reference: its type, whether it names (or passes through) a function, and
 *  whether some segment is undefined. A reference past a function is a function reference, not an
 *  undefined one. */
export function resolveRef(ref, ctx, env) {
  let cur = refBaseType(ref.head, ctx, env);
  // A reference into a type variable fixes that variable to `any`: later constraints on it do not
  // refine it (OPA probes p26–p30: `y := x; z := x + 1` and `f(x) := x.a + x` leave the parameter
  // `any`, while a constraint before the reference still binds it). Input and data are already `any`.
  if (ref.head.kind === 'Var' && ref.head.name !== 'input' && ref.head.name !== 'data' && isTvar(resolve(cur))) {
    unify(cur, ANY);
    cur = ANY;
  }
  let fnRef = isFn(cur);
  let undefRef = false;
  for (const seg of ref.path) {
    if (fnRef) break;
    const step = indexStep(cur, seg, ctx, env);
    if (!step.ok) {
      undefRef = true;
      cur = ANY;
      continue;
    }
    cur = step.type;
    if (isFn(cur)) fnRef = true;
  }
  return { type: fnRef ? FN : cur, fnRef, undefRef };
}

/** The declaration and result type of a call, or null when the callee is not resolved. The resolve stage
 *  (L004) sets `call.target`: a builtin carries its name, a user function its tree path, and an
 *  unresolved callee stays null — an undefined function or a shadowed call, which another stage
 *  reports. */
export function callDecl(call, ctx) {
  if (call.target === null || call.target === undefined) return null;
  if (call.target.kind === 'builtin') {
    // `or` (`|`, set union) is also the comprehension separator, and this head parses comprehensions
    // as `or` calls (L026 is unlanded): a comprehension `[x | body]` becomes `[or(x, body)]`, whose
    // arguments do not fit set union and whose set result would poison later checks (a `sum` of the
    // comprehension, a `count` of it). `or` is not in this leaf's scope (L037), so it is left
    // unchecked here and its result is `any`.
    if (call.target.name === 'or') return null;
    const entry = catalogueEntry(call.target.name);
    if (entry) return { params: entry.decl.args, result: entry.decl.result, name: call.target.name };
    return null;
  }
  if (call.target.kind === 'function') {
    const node = nodeAt(ctx.tree, call.target.path);
    const info = node ? ctx.table.get(node) : undefined;
    if (info?.params) return { params: info.params, result: info.result, name: printRef(call.fn) };
  }
  return null;
}

/** Whether the call's arguments fit its declaration: every input argument overlaps its parameter, and
 *  an output argument overlaps the result. A variable output argument fits when it is unbound (a
 *  type variable overlaps everything) and fails when it is bound to a wrong type. */
export function argsFit(decl, argTypes, _call) {
  const arity = decl.params.length;
  for (let i = 0; i < Math.min(arity, argTypes.length); i += 1) {
    if (isFn(argTypes[i])) return false;
    if (!overlaps(argTypes[i], decl.params[i])) return false;
  }
  if (argTypes.length > arity && !overlaps(argTypes[arity], decl.result)) return false;
  return true;
}

/** The pure type of a call: the declaration's result when the arguments fit, `any` otherwise. */
function callType(call, ctx, env) {
  const argTypes = call.args.map((a) => typeOf(a, ctx, env));
  const decl = callDecl(call, ctx);
  if (decl === null) return ANY;
  if (call.args.length < decl.params.length || call.args.length > decl.params.length + 1) return ANY;
  return argsFit(decl, argTypes, call) ? decl.result : ANY;
}

/** The pure type of a term. A call whose arguments do not fit has result `any`; a reference to a
 *  function has type `fn`; an undefined reference has type `any`. */
export function typeOf(term, ctx, env) {
  if (term === null || typeof term !== 'object') return ANY;
  switch (term.kind) {
    case 'Scalar':
      return { kind: typeName(term.value) };
    case 'Var':
      return varType(env, term.name);
    case 'Ref':
      return resolveRef(term, ctx, env).type;
    case 'Call':
      return callType(term, ctx, env);
    case 'ArrayTerm':
      return { kind: 'array', static: term.items.map((i) => typeOf(i, ctx, env)), dynamic: null };
    case 'SetTerm': {
      // An empty set literal (`set()`) is an empty set: a scalar segment into it is an undefined
      // reference, while a variable segment is fine (OPA probes p7/p35). The `empty` flag marks
      // it; it does not affect argument compatibility (an empty set fits any set parameter).
      if (term.items.length === 0) return { kind: 'set', of: ANY, empty: true };
      return { kind: 'set', of: unionOf(term.items.map((i) => typeOf(i, ctx, env))) };
    }
    case 'ObjectTerm': {
      return objectType(term.entries, (k) => typeOf(k, ctx, env), (v) => typeOf(v, ctx, env));
    }
    case 'Template':
      return { kind: 'string' };
    case 'ArrayCompr':
      return { kind: 'array', static: null, dynamic: closeType(typeOf(term.term, ctx, env)) };
    case 'SetCompr':
      return { kind: 'set', of: closeType(typeOf(term.term, ctx, env)) };
    case 'ObjectCompr':
      return {
        kind: 'object',
        static: null,
        dynamic: { key: closeType(typeOf(term.key, ctx, env)), value: closeType(typeOf(term.value, ctx, env)) },
      };
    default:
      return ANY;
  }
}

/** The printed name of a call for its invalid-argument error: the resolved function path, or the
 *  builtin name. */
export function callName(call, ctx) {
  const decl = callDecl(call, ctx);
  return decl ? decl.name : printRef(call.fn);
}
