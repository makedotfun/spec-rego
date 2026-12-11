// Catalogue declarations as types (L035-type-check), the element/key/value projections
// of a type, and fresh copies of inferred rule types for each use.

import { keyOf } from '../../core/value.js';
import { ANY, BOOLEAN, NULL, NUMBER, STRING, deref, placeholder, scalarTypeOf, tvar, unionOf } from './types.js';

/** The type object of a catalogue declaration type (core/types.js's shape). */
export function declType(t) {
  switch (t.kind) {
    case 'any':
      return t.of.length === 0 ? ANY : unionOf(t.of.map(declType));
    case 'array':
      return t.static !== null
        ? { t: 'array', elems: t.static.map(declType), of: unionOf(t.static.map(declType)) }
        : { t: 'array', elems: null, of: declType(t.dynamic) };
    case 'set':
      return { t: 'set', of: declType(t.of) };
    case 'object': {
      const entries = new Map();
      for (const f of t.static ?? []) entries.set(keyOf(f.key), { key: f.key, type: declType(f.value) });
      if (t.dynamic !== null) {
        return {
          t: 'object', entries, dyn: true, optStatic: true,
          keyOfT: declType(t.dynamic.key), valOf: declType(t.dynamic.value),
        };
      }
      return {
        t: 'object', entries, dyn: false, optStatic: true,
        keyOfT: unionOf([...entries.values()].map((e) => scalarTypeOf(e.key))),
        valOf: unionOf([...entries.values()].map((e) => e.type)),
      };
    }
    case 'null':
      return NULL;
    case 'boolean':
      return BOOLEAN;
    case 'number':
      return NUMBER;
    default:
      return STRING;
  }
}

/** The element type of a collection type: what `x in xs` and `xs[_]` give. */
export function elemType(t) {
  t = deref(t);
  if (t.t === 'array' || t.t === 'set') return t.of;
  if (t.t === 'object') return objectValueType(t);
  if (t.t === 'union') return unionOf(t.of.map(elemType));
  return ANY;
}

/** The key type of a collection type: what `k in xs` (two-variable form) gives. */
export function keyType(t) {
  t = deref(t);
  if (t.t === 'array') return NUMBER;
  if (t.t === 'object') return objectKeyType(t);
  if (t.t === 'set') return t.of;
  if (t.t === 'union') return unionOf(t.of.map(keyType));
  return ANY;
}

/** The type of an object's values at an unknown key: its static values and its dynamic value. */
export function objectValueType(t) {
  const parts = [...(t.entries?.values() ?? [])].map((e) => e.type);
  if (t.dyn) parts.push(t.valOf);
  return parts.length === 0 ? ANY : unionOf(parts);
}

/** The type of an object's keys at an unknown key: its static keys' types, else its dynamic key. */
export function objectKeyType(t) {
  const parts = [...(t.entries?.values() ?? [])].map((e) => scalarTypeOf(e.key));
  if (t.dyn) parts.push(t.keyOfT);
  return parts.length > 0 ? unionOf(parts) : ANY;
}

/** A copy of type `t` with fresh variables, for using a rule's inferred type at a call or ref. */
export function instantiate(t) {
  return cloneType(t, new Map());
}

function cloneType(t, map) {
  t = deref(t);
  if (t.t === 'var') {
    if (!map.has(t.id)) map.set(t.id, t.placeholder ? placeholder() : tvar());
    return map.get(t.id);
  }
  if (t.t === 'array') {
    return { t: 'array', elems: t.elems === null ? null : t.elems.map((e) => cloneType(e, map)), of: cloneType(t.of, map) };
  }
  if (t.t === 'set') return { t: 'set', of: cloneType(t.of, map) };
  if (t.t === 'object') {
    return {
      t: 'object',
      entries: t.entries === null ? null : new Map([...t.entries].map(([k, v]) => [k, { key: v.key, type: cloneType(v.type, map) }])),
      dyn: t.dyn,
      optStatic: t.optStatic,
      keyOfT: cloneType(t.keyOfT, map),
      valOf: cloneType(t.valOf, map),
    };
  }
  if (t.t === 'union') return unionOf(t.of.map((e) => cloneType(e, map)));
  return t;
}
