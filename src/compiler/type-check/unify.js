// Type unification (L035-type-check), OPA v1.23.0's types.Unify as the oracle shows it: two types unify when
// they could be one value (overlap), not when one is a subtype of the other. `any` unifies with everything;
// a union unifies when any member does; static arrays and objects are exact (same length, same keys) unless a
// dynamic part is present, when the static fields need only be compatible with it.

import { typeText } from '../../core/types.js';

/** The `any` type: every value. */
export const ANY = Object.freeze({ kind: 'any', of: [] });
export const NULL_T = Object.freeze({ kind: 'null' });
export const BOOL_T = Object.freeze({ kind: 'boolean' });
export const NUM_T = Object.freeze({ kind: 'number' });
export const STR_T = Object.freeze({ kind: 'string' });

export function isAny(t) {
  return t.kind === 'any' && t.of.length === 0;
}

export function isUnion(t) {
  return t.kind === 'any' && t.of.length > 0;
}

/** The union of `types`, simplified: flattened, deduped, `any` when any member is `any`. */
export function unionOf(types) {
  const flat = [];
  for (const t of types) {
    if (isAny(t)) return ANY;
    if (isUnion(t)) flat.push(...t.of);
    else flat.push(t);
  }
  const seen = new Set();
  const out = [];
  for (const t of flat) {
    const k = typeText(t);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  if (out.length === 0) return ANY;
  if (out.length === 1) return out[0];
  return { kind: 'any', of: out };
}

/** Whether the argument type `arg` is acceptable where `param` is declared, and the type the argument is
 * refined to; null when it cannot be accepted. An object argument may name a subset of the declared fields
 * (the declared fields are the options the callee reads, not a shape the argument must fill); a field the
 * argument does name must match the declared type, and a field it names that the declaration does not must
 * be covered by the declared dynamic part. Every other type unifies, as before. */
export function checkArg(arg, param) {
  if (isUnion(param)) {
    const got = param.of.map((m) => checkArg(arg, m)).filter((t) => t !== null);
    return got.length === 0 ? null : unionOf(got);
  }
  if (isUnion(arg)) {
    const got = arg.of.map((m) => checkArg(m, param)).filter((t) => t !== null);
    return got.length === 0 ? null : unionOf(got);
  }
  if (arg.kind === 'object' && param.kind === 'object') {
    for (const f of arg.static ?? []) {
      const declared = (param.static ?? []).find((g) => g.key === f.key);
      if (declared !== undefined) {
        if (checkArg(f.value, declared.value) === null) return null;
      } else if (param.dynamic !== null) {
        if (unify(STR_T, param.dynamic.key) === null) return null;
        if (checkArg(f.value, param.dynamic.value) === null) return null;
      } else {
        return null;
      }
    }
    if (arg.dynamic !== null && param.dynamic !== null) {
      if (unify(arg.dynamic.key, param.dynamic.key) === null) return null;
      if (checkArg(arg.dynamic.value, param.dynamic.value) === null) return null;
    }
    return arg;
  }
  return unify(arg, param);
}

/** Deep equality of two types, by their text. */
export function sameType(a, b) {
  return typeText(a) === typeText(b);
}

function unifyArray(a, b) {
  if (a.static !== null && b.static !== null) {
    if (a.static.length !== b.static.length) return null;
    const elems = [];
    for (let i = 0; i < a.static.length; i++) {
      const u = unify(a.static[i], b.static[i]);
      if (u === null) return null;
      elems.push(u);
    }
    return { kind: 'array', static: elems, dynamic: null };
  }
  if (a.static !== null) {
    const elems = [];
    for (const t of a.static) {
      const u = unify(t, b.dynamic);
      if (u === null) return null;
      elems.push(u);
    }
    return { kind: 'array', static: elems, dynamic: null };
  }
  if (b.static !== null) {
    const elems = [];
    for (const t of b.static) {
      const u = unify(a.dynamic, t);
      if (u === null) return null;
      elems.push(u);
    }
    return { kind: 'array', static: elems, dynamic: null };
  }
  const d = unify(a.dynamic, b.dynamic);
  return d === null ? null : { kind: 'array', static: null, dynamic: d };
}

/** Whether every static field of `a` is in `b`'s static fields or covered by `b`'s dynamic part. */
function staticCovered(a, b) {
  for (const f of a.static ?? []) {
    if (!(b.static ?? []).some((g) => g.key === f.key) && b.dynamic === null) return false;
  }
  return true;
}

function unifyObject(a, b) {
  const merged = new Map();
  for (const f of a.static ?? []) merged.set(f.key, f.value);
  for (const f of b.static ?? []) {
    if (merged.has(f.key)) {
      const u = unify(merged.get(f.key), f.value);
      if (u === null) return null;
      merged.set(f.key, u);
    } else {
      if (a.dynamic === null) return null;
      merged.set(f.key, f.value);
    }
  }
  if (!staticCovered(a, b)) return null;
  let dynamic = null;
  if (a.dynamic !== null && b.dynamic !== null) {
    const k = unify(a.dynamic.key, b.dynamic.key);
    const v = unify(a.dynamic.value, b.dynamic.value);
    if (k === null || v === null) return null;
    dynamic = { key: k, value: v };
  } else if (a.dynamic !== null) dynamic = a.dynamic;
  else if (b.dynamic !== null) dynamic = b.dynamic;
  const stat = [...merged.entries()].map(([key, value]) => ({ key, value }));
  return { kind: 'object', static: stat.length === 0 && dynamic !== null ? null : stat, dynamic };
}

/** The most specific type both `a` and `b` could be, or null when they cannot be one value. */
export function unify(a, b) {
  if (isAny(a)) return b;
  if (isAny(b)) return a;
  if (isUnion(a)) {
    const got = a.of.map((m) => unify(m, b)).filter((t) => t !== null);
    return got.length === 0 ? null : unionOf(got);
  }
  if (isUnion(b)) {
    const got = b.of.map((m) => unify(a, m)).filter((t) => t !== null);
    return got.length === 0 ? null : unionOf(got);
  }
  if (a.kind !== b.kind) return null;
  switch (a.kind) {
    case 'null':
    case 'boolean':
    case 'number':
    case 'string':
      return a;
    case 'array':
      return unifyArray(a, b);
    case 'set': {
      const of = unify(a.of, b.of);
      return of === null ? null : { kind: 'set', of };
    }
    case 'object':
      return unifyObject(a, b);
    default:
      return null;
  }
}
