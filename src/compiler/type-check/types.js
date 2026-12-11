// The type objects of the type checker (L035-type-check): OPA's types, with type variables
// that unify across a body. A type is {t} with:
//   'any'                       every value
//   'null' 'boolean' 'number' 'string'
//   'union'  of: [types]        one of them (OPA's Any with members)
//   'array'  elems: [types]|null (static), of: the element type (union of elems when static)
//   'set'    of: the element type
//   'object' entries: Map keyOf(key) -> {key, type} | null (static fields), dyn: has a dynamic
//            part, keyOfT/valOf: the dynamic key/value types (or the unions of the static ones),
//            optStatic: static fields may be absent (a declaration's or an extent's)
//   'function'                  a function used as a value: unifies with nothing but any/function
//   'var'    id, bound, placeholder (an empty set's element type)
//
// Unification binds variables and answers whether the two types can be one value's type, as
// OPA's types.Unify does: a union unifies when one of its members does. Bindings are journalled
// so a failed or speculative unification (a union member tried, an `==` checked) rolls back.

import { RegoNumber } from '../../core/number.js';
import { keyOf, objectOf, RegoObject, RegoSet, setOf } from '../../core/value.js';

export const ANY = Object.freeze({ t: 'any' });
export const NULL = Object.freeze({ t: 'null' });
export const BOOLEAN = Object.freeze({ t: 'boolean' });
export const NUMBER = Object.freeze({ t: 'number' });
export const STRING = Object.freeze({ t: 'string' });
export const FUNCTION = Object.freeze({ t: 'function' });

let varSeq = 0;

/** A fresh type variable. */
export function tvar() {
  return { t: 'var', id: varSeq++, bound: null };
}

/** The element type of an empty set: a variable OPA's checker widens to any rather than fail through. */
export function placeholder() {
  return { t: 'var', id: varSeq++, bound: null, placeholder: true };
}

/** The type a variable chain ends at. */
export function deref(x) {
  while (x.t === 'var' && x.bound !== null) x = x.bound;
  return x;
}

/** The scalar type of a ground value `v`. */
export function scalarTypeOf(v) {
  if (v === null) return NULL;
  if (v === true || v === false) return BOOLEAN;
  if (v instanceof RegoNumber) return NUMBER;
  return STRING;
}

/** The type of a ground value: scalars by kind, collections structurally. */
export function valueType(v) {
  if (Array.isArray(v)) {
    const elems = v.map(valueType);
    return { t: 'array', elems, of: unionOf(elems) };
  }
  if (v instanceof RegoObject) {
    const entries = new Map();
    for (const [k, val] of v.entries()) entries.set(keyOf(k), { key: k, type: valueType(val) });
    return { t: 'object', entries, dyn: false, optStatic: false, keyOfT: ANY, valOf: ANY };
  }
  if (v instanceof RegoSet) {
    return { t: 'set', of: unionOf([...v.values()].map(valueType)) };
  }
  return scalarTypeOf(v);
}

function typeKey(t, depth) {
  t = deref(t);
  if (depth > 6) return '...';
  if (t.t === 'var') return `var${t.id}`;
  if (t.t === 'array') {
    const elems = t.elems === null ? '*' : t.elems.map((e) => typeKey(e, depth + 1)).join(',');
    return `array[${elems}:${typeKey(t.of, depth + 1)}]`;
  }
  if (t.t === 'set') return `set[${typeKey(t.of, depth + 1)}]`;
  if (t.t === 'object') {
    const entries = t.entries === null
      ? '*'
      : [...t.entries].map(([k, v]) => `${k}:${typeKey(v.type, depth + 1)}`).sort().join(',');
    return `object{${entries}:${typeKey(t.keyOfT, depth + 1)}:${typeKey(t.valOf, depth + 1)}}`;
  }
  if (t.t === 'union') return `union<${t.of.map((e) => typeKey(e, depth + 1)).sort().join(',')}>`;
  return t.t;
}

/** The union of `list`: any absorbs, duplicates drop, one member stands alone. */
export function unionOf(list) {
  const flat = [];
  for (const item of list) {
    const d = deref(item);
    if (d.t === 'any') return ANY;
    if (d.t === 'union') flat.push(...d.of);
    else flat.push(d);
  }
  const seen = new Set();
  const out = [];
  for (const item of flat) {
    const key = typeKey(item, 0);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  if (out.length === 0) return ANY;
  return out.length === 1 ? out[0] : { t: 'union', of: out };
}


/** The ground value of `term`, or undefined when it is not ground. */
export function groundValue(term) {
  switch (term.kind) {
    case 'Scalar':
      return term.value;
    case 'ArrayTerm': {
      const vals = term.items.map(groundValue);
      return vals.includes(undefined) ? undefined : vals;
    }
    case 'SetTerm': {
      const vals = term.items.map(groundValue);
      return vals.includes(undefined) ? undefined : setOf(vals);
    }
    case 'ObjectTerm': {
      const pairs = [];
      for (const [k, v] of term.entries) {
        const key = groundValue(k);
        const val = groundValue(v);
        if (key === undefined || val === undefined) return undefined;
        pairs.push([key, val]);
      }
      return objectOf(pairs);
    }
    default:
      return undefined;
  }
}
