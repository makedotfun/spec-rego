// L035-type-check: type constructors, unions and the subtype relation over core/types.js shapes.
// A union (any with members) is a subtype when one member is: OPA accepts a value whose inferred
// type may be the wanted one (a rule defined as both number and string may be added to a number),
// and rejects only when no member can be. The empty union member list is `any` itself.

import { typeText } from '../../core/types.js';

export const ANY = { kind: 'any', of: [] };
// The bottom type: the element type of set(), which no value has. A union of no members is this,
// not `any`: set() indexed is an undefined ref, and set() matched against set() is a match error.
export const NEVER = { kind: 'never' };
export const scalar = (kind) => ({ kind });
export const arrayOf = (dynamic) => ({ kind: 'array', static: null, dynamic });
export const staticArray = (elems) => ({ kind: 'array', static: elems, dynamic: null });
export const setOf = (of) => ({ kind: 'set', of });
export const dynamicObject = (key, value) => ({ kind: 'object', static: null, dynamic: { key, value } });
export const staticObject = (fields) => ({ kind: 'object', static: fields, dynamic: null });

export const isAny = (t) => t.kind === 'any' && t.of.length === 0;
export const isUnion = (t) => t.kind === 'any' && t.of.length > 0;
export const isNever = (t) => t.kind === 'never';

/** The union of `types`, flattened and deduplicated; `any` absorbs, one member stands alone. */
export function unionOf(types) {
  const members = [];
  const seen = new Set();
  for (const t of types) {
    if (isAny(t)) return ANY;
    if (isNever(t)) continue;
    for (const m of isUnion(t) ? t.of : [t]) {
      const key = typeText(m);
      if (!seen.has(key)) {
        seen.add(key);
        members.push(m);
      }
    }
  }
  if (members.length === 0) return NEVER;
  return members.length === 1 ? members[0] : { kind: 'any', of: members };
}

function arraySubtype(have, want) {
  if (want.static !== null) {
    if (have.static !== null) {
      return have.static.length === want.static.length
        && have.static.every((t, i) => subtype(t, want.static[i]));
    }
    return want.static.every((t) => subtype(have.dynamic, t));
  }
  if (have.static !== null) return have.static.every((t) => subtype(t, want.dynamic));
  return subtype(have.dynamic, want.dynamic);
}

function objectSubtype(have, want) {
  if (want.static !== null && want.dynamic === null && have.static !== null
    && have.static.some((f) => !want.static.some((g) => g.key === f.key))) return false;
  if (want.static !== null) {
    for (const field of want.static) {
      const own = have.static?.find((f) => f.key === field.key);
      if (own !== undefined) {
        if (!subtype(own.value, field.value)) return false;
      } else if (have.dynamic !== null) {
        if (!subtype(have.dynamic.value, field.value)) return false;
      } else if (want.dynamic === null) return false;
      // else the field is one an options object may omit (json.marshal_with_options {}).
    }
    if (want.dynamic === null) return true;
  }
  if (want.dynamic !== null) {
    if (have.dynamic !== null
      && !(subtype(have.dynamic.key, want.dynamic.key) && subtype(have.dynamic.value, want.dynamic.value))) {
      return false;
    }
    if (have.static !== null
      && !have.static.every((f) => subtype(scalar('string'), want.dynamic.key)
        && subtype(f.value, want.dynamic.value))) return false;
  }
  return true;
}

/** Whether a value of type `have` may stand where `want` is declared. */
export function subtype(have, want) {
  if (isNever(have)) return true;
  if (isNever(want)) return isAny(have);
  if (isAny(have) || isAny(want)) return true;
  if (isUnion(have)) return have.of.some((m) => subtype(m, want));
  if (isUnion(want)) return want.of.some((m) => subtype(have, m));
  if (have.kind !== want.kind) return false;
  if (have.kind === 'array') return arraySubtype(have, want);
  if (have.kind === 'set') return subtype(have.of, want.of);
  if (have.kind === 'object') return objectSubtype(have, want);
  return true;
}

function arrayOverlaps(a, b) {
  if (a.static !== null && b.static !== null) {
    return a.static.length === b.static.length
      && a.static.every((t, i) => overlaps(t, b.static[i], false));
  }
  if (a.static !== null) return a.static.every((t) => overlaps(t, b.dynamic, false));
  if (b.static !== null) return b.static.every((t) => overlaps(t, a.dynamic, false));
  return overlaps(a.dynamic, b.dynamic, false);
}

function objectOverlaps(a, b) {
  if (a.static !== null && b.static !== null && a.dynamic === null && b.dynamic === null) {
    return a.static.length === b.static.length && a.static.every((f) => {
      const g = b.static.find((h) => h.key === f.key);
      return g !== undefined && overlaps(f.value, g.value);
    });
  }
  const fields = [...(a.static ?? []), ...(b.static ?? [])];
  const dyn = a.dynamic ?? b.dynamic;
  if (dyn !== null && fields.some((f) => !overlaps(f.value, dyn.value))) return false;
  if (a.dynamic !== null && b.dynamic !== null) {
    return overlaps(a.dynamic.key, b.dynamic.key) && overlaps(a.dynamic.value, b.dynamic.value);
  }
  return true;
}

/** Whether a value could have both types: unification (`=`, `in`) of disjoint types is a match error. */
export function overlaps(a, b, top = true) {
  if (isAny(a) || isAny(b)) return true;
  if (isNever(a) || isNever(b)) return false;
  if (isUnion(a)) return a.of.some((m) => overlaps(m, b, top));
  if (isUnion(b)) return b.of.some((m) => overlaps(a, m, top));
  if (a.kind !== b.kind) return false;
  if (a.kind === 'array') return arrayOverlaps(a, b);
  if (a.kind === 'set') {
    if (isNever(a.of) && isNever(b.of)) return !top;
    if (isNever(a.of) || isNever(b.of)) return true;
    return overlaps(a.of, b.of);
  }
  if (a.kind === 'object') return objectOverlaps(a, b);
  return true;
}
