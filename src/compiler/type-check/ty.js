// The type operations of L035-type-check: type variables, overlap (argument compatibility) and unification
// (the `=`/`==` of a body literal), over core/types.js type objects plus two of this leaf's own kinds:
// a `tvar` (a fresh type variable, bound by unification, `any` while unbound) and `fn` (the type of a value
// that is a function rule set: it overlaps nothing but another function, never even `any`).

export const ANY = Object.freeze({ kind: 'any', of: [] });
export const FN = Object.freeze({ kind: 'fn' });

let nextId = 1;

/** A fresh, unbound type variable. */
export function freshVar() {
  return { kind: 'tvar', id: nextId, link: null };
}

export function isTvar(t) {
  return t !== null && typeof t === 'object' && t.kind === 'tvar';
}

/** `t` with every type-variable link followed; a bound variable answers its binding. */
export function resolve(t) {
  let cur = t;
  while (isTvar(cur) && cur.link !== null) cur = cur.link;
  return cur;
}

export function isAny(t) {
  const r = resolve(t);
  return r.kind === 'any' && r.of.length === 0;
}

export function isFn(t) {
  return resolve(t).kind === 'fn';
}

/** A canonical string for `t` (bound variables resolved): equality and change detection. */
export function typeKey(t) {
  const r = resolve(t);
  switch (r.kind) {
    case 'tvar': return `?${r.id}`;
    case 'any': return r.of.length === 0 ? 'any' : `any<${r.of.map(typeKey).join(',')}>`;
    case 'array':
      return r.static !== null ? `[${r.static.map(typeKey).join(',')}]` : `array[${typeKey(r.dynamic)}]`;
    case 'set': return r.empty ? 'set[empty]' : `set[${typeKey(r.of)}]`;
    case 'object': {
      const fields = r.static === null ? '' : `{${[...r.static].sort((a, b) => (a.key < b.key ? -1 : 1)).map((f) => `${JSON.stringify(f.key)}:${typeKey(f.value)}`).join(',')}}`;
      const dyn = r.dynamic === null ? '' : `[${typeKey(r.dynamic.key)}:${typeKey(r.dynamic.value)}]`;
      return `object${fields}${dyn}`;
    }
    default: return r.kind;
  }
}

/** The union of `members`: flattened, deduplicated, a bare `any` member swallowing the rest. */
export function unionOf(members) {
  const flat = [];
  for (const m of members) {
    const r = resolve(m);
    if (r.kind === 'any' && r.of.length > 0) flat.push(...r.of);
    else flat.push(r);
  }
  if (flat.some((m) => m.kind === 'any' && m.of.length === 0)) return { kind: 'any', of: [] };
  const seen = new Set();
  const out = [];
  for (const m of flat) {
    const k = typeKey(m);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(m);
    }
  }
  if (out.length === 0) return { kind: 'any', of: [] };
  if (out.length === 1) return out[0];
  return { kind: 'any', of: out };
}

/** The static fields of the object type `t` as a Map, or null when it has none. */
function staticFields(t) {
  if (t.static === null) return null;
  return new Map(t.static.map((f) => [f.key, f.value]));
}

/** Whether the object types `a` and `b` can share a value (argument compatibility). A static field
 *  missing on the other side is covered by that side's dynamic part, and is also excused when the
 *  field's own side has a dynamic part: a type with a dynamic part lists its static fields as the
 *  fields it is known to have, not fields that must be present (OPA probes p7/p8: an
 *  `object{"indent": string, ...}[string: any]` parameter accepts `{"indent": "x"}`). */
function overlapsObject(a, b) {
  const fa = staticFields(a);
  const fb = staticFields(b);
  const checkFields = (fields, other, otherDyn, ownDyn, skipKey) => {
    if (fields === null) return true;
    for (const [key, value] of fields) {
      if (other !== null && other.has(key)) {
        if (!overlaps(value, other.get(key))) return false;
      } else if (otherDyn !== null) {
        // The field's key must overlap the other side's dynamic key: a string key needs a string
        // dynamic key, a number key a number one (OPA probes p5: `{1: "a"}` is not covered by a
        // string-keyed dynamic part). EXCEPT when the other side's dynamic part comes from a bare
        // variable key (`{k: 1}`, marked open): a variable key is not a fixed key type, so OPA
        // accepts the argument regardless of the key type and only checks the value (p31/p33:
        // `{k: 1}` with k a number fits a `{"a": number}` parameter).
        const keyKind = key === null ? 'null' : typeof key;
        if (!skipKey && !overlaps({ kind: keyKind }, otherDyn.key)) return false;
        if (!overlaps(value, otherDyn.value)) return false;
      } else if (ownDyn !== null) {
        // The field's own side has a dynamic part, so the field is optional there.
      } else return false;
    }
    return true;
  };
  // Only the second side's (the parameter's) fields are excused by its own dynamic part: an
  // argument's extra static field is not excused by the argument having a dynamic part.
  if (!checkFields(fa, fb, b.dynamic, null, false)) return false;
  if (!checkFields(fb, fa, a.dynamic, b.dynamic, a.open === true)) return false;
  if (a.dynamic !== null && b.dynamic !== null) {
    return overlaps(a.dynamic.key, b.dynamic.key) && overlaps(a.dynamic.value, b.dynamic.value);
  }
  return true;
}

/** Whether the values of types `a` and `b` can share a value: `any` overlaps everything, a union overlaps
 *  when a member does, a tuple needs every element to overlap, a function overlaps nothing, not even
 *  another function. */
export function overlaps(a, b) {
  const x = resolve(a);
  const y = resolve(b);
  if (x.kind === 'fn' || y.kind === 'fn') return false;
  if (x.kind === 'tvar' || y.kind === 'tvar') return true;
  if (x.kind === 'any' && x.of.length === 0) return true;
  if (y.kind === 'any' && y.of.length === 0) return true;
  if (x.kind === 'any') return x.of.some((m) => overlaps(m, y));
  if (y.kind === 'any') return y.of.some((m) => overlaps(x, m));
  if (x.kind !== y.kind) return false;
  return kindResult(x, y, overlaps, overlapsObject);
}

/** Whether the object types `a` and `b` unify (the `=`/`==` of a body literal): identical static key sets
 *  with field-wise unification when both are purely static; dynamic parts unify with each other, and a
 *  dynamic side against a static side always unifies (OPA probes p19: neither keys nor values are checked). */
function unifyObject(a, b) {
  if (a.dynamic === null && b.dynamic === null) {
    const fa = staticFields(a);
    const fb = staticFields(b);
    if ((fa === null) !== (fb === null)) return false;
    if (fa === null) return true;
    if (fa.size !== fb.size) return false;
    for (const [key, value] of fa) {
      if (!fb.has(key) || !unify(value, fb.get(key))) return false;
    }
    return true;
  }
  if (a.dynamic !== null && b.dynamic !== null) {
    if (!unify(a.dynamic.key, b.dynamic.key) || !unify(a.dynamic.value, b.dynamic.value)) return false;
  }
  const fa = staticFields(a);
  const fb = staticFields(b);
  if (fa !== null && fb !== null) {
    for (const [key, value] of fa) {
      if (fb.has(key) && !unify(value, fb.get(key))) return false;
    }
  }
  return true;
}

/** Unify the types `a` and `b` (the `=`/`==` of a body literal, a `:=` pattern, a function argument pattern):
 *  `any` never refines, a union never refines (overlap only), a variable binds or aliases, composites unify
 *  structurally. Answers whether they can be one value; a failure leaves the program to report a match error. */
export function unify(a, b) {
  const x = resolve(a);
  const y = resolve(b);
  // Already the same type (notably the same type variable, after a body re-check aliases its
  // parameters): linking it to itself would make `resolve` loop forever.
  if (x === y) return true;
  if (isTvar(x)) {
    x.link = y;
    return true;
  }
  if (isTvar(y)) {
    y.link = x;
    return true;
  }
  if (x.kind === 'any' && x.of.length === 0) return true;
  if (y.kind === 'any' && y.of.length === 0) return true;
  if (x.kind === 'any' || y.kind === 'any') return overlaps(x, y);
  if (x.kind === 'fn' || y.kind === 'fn') return x.kind === 'fn' && y.kind === 'fn';
  if (x.kind !== y.kind) return false;
  return kindResult(x, y, unify, unifyObject);
}

/** The array part of a same-kind combination: two static tuples need equal length and element-wise
 *  combination; a static tuple against a dynamic array needs every element to combine with the
 *  dynamic element type; two dynamic arrays combine their element types. */
function combineArray(x, y, combine) {
  if (x.static !== null && y.static !== null) {
    return x.static.length === y.static.length && x.static.every((e, i) => combine(e, y.static[i]));
  }
  if (x.static !== null) return x.static.every((e) => combine(e, y.dynamic));
  if (y.static !== null) return y.static.every((e) => combine(e, x.dynamic));
  return combine(x.dynamic, y.dynamic);
}

/** The same-kind combination of two resolved types: scalars always combine, arrays and sets combine
 *  element-wise, objects use the object combiner. */
function kindResult(x, y, combine, objectFn) {
  switch (x.kind) {
    case 'null':
    case 'boolean':
    case 'number':
    case 'string':
      return true;
    case 'array':
      return combineArray(x, y, combine);
    case 'set':
      return combine(x.of, y.of);
    case 'object':
      return objectFn(x, y);
    default:
      return false;
  }
}

/** The combination of the per-definition types `types` of one function parameter or return: `any` wins,
 *  otherwise their union. */
export function combineTypes(types) {
  return unionOf(types);
}

/** `t` with every unbound variable read as `any` (the type a definition leaves behind). */
export function closeType(t) {
  const r = resolve(t);
  if (r.kind === 'tvar') return { kind: 'any', of: [] };
  if (r.kind === 'any' && r.of.length > 0) return unionOf(r.of.map(closeType));
  if (r.kind === 'array' && r.static !== null) return { kind: 'array', static: r.static.map(closeType), dynamic: null };
  if (r.kind === 'array') return { kind: 'array', static: null, dynamic: closeType(r.dynamic) };
  if (r.kind === 'set') return { kind: 'set', of: closeType(r.of), ...(r.empty ? { empty: true } : {}) };
  if (r.kind === 'object') {
    return {
      kind: 'object',
      static: r.static === null ? null : r.static.map((f) => ({ key: f.key, value: closeType(f.value) })),
      dynamic: r.dynamic === null ? null : { key: closeType(r.dynamic.key), value: closeType(r.dynamic.value) },
      ...(r.open ? { open: true } : {}),
    };
  }
  return r;
}
