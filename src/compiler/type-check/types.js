// The type lattice of L035-type-check (DESIGN.md "The catalogue", "Compile stages"): the small
// vocabulary the checker reasons with — the catalogue's type objects (core/types.js) plus a local
// function type for a rule set that is a function. `any` with no members is every value; `any` with
// members is one of them. join() widens two types to their least common supertype; compatible() is
// OPA's unifies: two types are compatible when a value could have both, so only a clear clash is an
// error, and a function type is compatible with no value type at all.

import { typeText } from '../../core/types.js';
import { typeName } from '../../core/value.js';

/** The type of every value. */
export const ANY = Object.freeze({ kind: 'any', of: [] });

/** True when `t` is the unbounded `any`. */
export function isAny(t) {
  return t !== null && t !== undefined && t.kind === 'any' && t.of.length === 0;
}

/** True when `t` is a function type. */
export function isFunctionType(t) {
  return t !== null && t !== undefined && t.kind === 'function';
}

/** A function type: `args` the parameter types, `result` the result type. */
export function functionType(args, result) {
  return { kind: 'function', args, result };
}

/** The type of a scalar Rego value: null, a boolean, a RegoNumber, a string. */
export function scalarType(value) {
  return { kind: typeName(value) };
}

/** A canonical string for `t`, for equality and dedup; a function type names its parts. */
export function typeKey(t) {
  if (t.kind === 'function') return `(${t.args.map(typeKey).join(', ')}) => ${typeKey(t.result)}`;
  return typeText(t);
}

/** True when `a` and `b` are the same type, structurally. */
export function sameType(a, b) {
  return typeKey(a) === typeKey(b);
}

/** The least upper bound of a union's members and `other`: the set union, deduped, flattened. A
 * pairwise join would collapse `join(U, U)` to `any` whenever one member failed to join with
 * `other` — the union itself is the least upper bound, so its members stay. A single member
 * returns as itself, not as a one-member union. */
function joinUnion(members, other) {
  const seen = new Set();
  const out = [];
  const push = (t) => {
    if (t !== null && t !== undefined && t.kind === 'any' && t.of.length > 0) {
      for (const sub of t.of) push(sub);
      return;
    }
    if (t === null || t === undefined) return;
    const key = typeKey(t);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(t);
    }
  };
  for (const m of members) push(m);
  push(other);
  return out.length === 1 ? out[0] : { kind: 'any', of: out };
}

function joinArray(a, b) {
  if (a.static !== null && b.static !== null && a.static.length === b.static.length) {
    return { kind: 'array', static: a.static.map((t, i) => join(t, b.static[i])), dynamic: null };
  }
  const elems = [];
  if (a.static !== null) elems.push(...a.static);
  if (a.dynamic !== null) elems.push(a.dynamic);
  if (b.static !== null) elems.push(...b.static);
  if (b.dynamic !== null) elems.push(b.dynamic);
  let dyn = elems[0];
  for (let i = 1; i < elems.length; i++) dyn = join(dyn, elems[i]);
  return { kind: 'array', static: null, dynamic: dyn };
}

function joinObject(a, b) {
  if (a.static !== null && b.static !== null) {
    const fields = [];
    for (const f of a.static) {
      const g = b.static.find((x) => x.key === f.key);
      if (g !== undefined) fields.push({ key: f.key, value: join(f.value, g.value) });
    }
    const dyn = a.dynamic !== null && b.dynamic !== null
      ? { key: join(a.dynamic.key, b.dynamic.key), value: join(a.dynamic.value, b.dynamic.value) }
      : (a.dynamic ?? b.dynamic);
    return { kind: 'object', static: fields, dynamic: dyn };
  }
  return { kind: 'object', static: null, dynamic: { key: ANY, value: ANY } };
}

/** The least upper bound of `a` and `b`: `any` when they share no shape. `any` is the top: a join
 * with it is `any`, so a definition that leaves a parameter unconstrained widens it. */
export function join(a, b) {
  if (a === null || a === undefined) return b;
  if (b === null || b === undefined) return a;
  if (isAny(a)) return a;
  if (isAny(b)) return b;
  if (a.kind === 'any') return joinUnion(a.of, b);
  if (b.kind === 'any') return joinUnion(b.of, a);
  if (a.kind !== b.kind) return ANY;
  switch (a.kind) {
    case 'array': return joinArray(a, b);
    case 'set': return { kind: 'set', of: join(a.of, b.of) };
    case 'object': return joinObject(a, b);
    case 'function': {
      if (a.args.length !== b.args.length) return ANY;
      return functionType(a.args.map((t, i) => join(t, b.args[i])), join(a.result, b.result));
    }
    default: return a;
  }
}

const joinAll = (ts) => ts.reduce((a, t) => (a === null ? t : join(a, t)), null) ?? ANY;

/** The element type of an array: the join of its static elements, or its dynamic element. OPA's
 * arrays are homogeneous (`array[T]`), not tuples, so two arrays are compared by that element
 * type — a length or per-index difference is a value-level unification failure, not a type error. */
function arrayElementType(t) {
  if (t.static !== null) return joinAll(t.static);
  return t.dynamic;
}

function compatibleArray(a, b) {
  const elemA = arrayElementType(a);
  const elemB = arrayElementType(b);
  if (elemA === null || elemA === undefined || elemB === null || elemB === undefined) return true;
  return compatible(elemA, elemB);
}

function compatibleObject(actual, expected) {
  if (expected.static !== null) {
    for (const f of expected.static) {
      const mine = actual.static !== null ? actual.static.find((x) => x.key === f.key) : undefined;
      if (mine !== undefined) {
        if (!compatible(mine.value, f.value)) return false;
      } else if (actual.dynamic !== null) {
        if (!compatible(actual.dynamic.value, f.value)) return false;
      }
      // A field the actual object lacks is a value-level difference, not a type error.
    }
  }
  if (expected.dynamic !== null && actual.static !== null) {
    for (const f of actual.static) {
      if (!compatible(f.value, expected.dynamic.value)) return false;
    }
  }
  return true;
}

function compatibleFunction(a, b) {
  if (a.args.length !== b.args.length) return false;
  for (let i = 0; i < a.args.length; i++) {
    if (!compatible(a.args[i], b.args[i])) return false;
  }
  return compatible(a.result, b.result);
}

/**
 * True when a value could be of both `actual` and `expected` (OPA's unifies): an unbounded `any`
 * matches everything but a function, a union matches when any member does, collections match
 * structurally, and a function matches only a function of the same arity.
 */
export function compatible(actual, expected) {
  if (actual === null || actual === undefined || expected === null || expected === undefined) return true;
  if (isFunctionType(actual) || isFunctionType(expected)) {
    return isFunctionType(actual) && isFunctionType(expected) && compatibleFunction(actual, expected);
  }
  if (isAny(actual) || isAny(expected)) return true;
  if (actual.kind === 'any') return actual.of.some((m) => compatible(m, expected));
  if (expected.kind === 'any') return expected.of.some((m) => compatible(actual, m));
  if (actual.kind !== expected.kind) return false;
  switch (actual.kind) {
    case 'array': return compatibleArray(actual, expected);
    case 'set': return compatible(actual.of, expected.of);
    case 'object': return compatibleObject(actual, expected);
    default: return true;
  }
}

/** Whether `actual` is a valid argument for the declared `expected` type. Stricter than
 * compatible() for a static array against a declared element type: every element must fit it, so
 * `sum([1, "a"])` is an error even though the array's joined element type is `any`. Unification
 * stays homogeneous (see compatibleArray); a call argument is checked element by element. */
export function argCompatible(actual, expected) {
  if (actual !== null && actual !== undefined && actual.kind === 'any' && actual.of.length > 0) {
    return actual.of.some((m) => argCompatible(m, expected));
  }
  if (expected !== null && expected !== undefined && expected.kind === 'any' && expected.of.length > 0) {
    return expected.of.some((m) => argCompatible(actual, m));
  }
  if (actual !== null && actual !== undefined && actual.kind === 'array' && actual.static !== null
    && expected !== null && expected !== undefined && expected.kind === 'array' && expected.dynamic !== null) {
    return actual.static.every((t) => argCompatible(t, expected.dynamic));
  }
  return compatible(actual, expected);
}
