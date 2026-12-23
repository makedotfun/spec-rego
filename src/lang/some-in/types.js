// The small type algebra L024-some-in's static match check reads a domain and a pattern
// in (static-match.js): OPA's type shapes as core/types.js writes them, plus `never` for
// a collection known to hold nothing. A union is `any` with its members in `of`; plain
// `any` has none and overlaps everything.

import { arrayOf, equal, keyOf, objectOf, setOf, typeName } from '../../core/value.js';

export const ANY = { kind: 'any', of: [] };
export const NEVER = { kind: 'never' };
const SCALARS = new Set(['null', 'boolean', 'number', 'string']);
export const scalar = (kind) => ({ kind });

// The type of a known value: its scalar kind, or `any` for a composite, whose exact
// shape a key type does not need here.
export const valueType = (v) => (SCALARS.has(typeName(v)) ? scalar(typeName(v)) : ANY);

function typeKey(t) {
  if (t.kind === 'any') return `any<${t.of.map(typeKey).join(',')}>`;
  if (t.kind === 'array') {
    return t.static !== null ? `[${t.static.map(typeKey).join(',')}]` : `array[${typeKey(t.dynamic)}]`;
  }
  if (t.kind === 'set') return `set[${typeKey(t.of)}]`;
  if (t.kind === 'object') {
    const fields = (t.static ?? []).map((f) => `${keyOf(f.key)}:${typeKey(f.value)}`).join(',');
    const dyn = t.dynamic === null ? '' : `[${typeKey(t.dynamic.key)}:${typeKey(t.dynamic.value)}]`;
    return `object{${fields}}${dyn}`;
  }
  return t.kind;
}

export function unionOf(types) {
  const flat = [];
  for (const t of types) {
    if (t.kind === 'any' && t.of.length === 0) return ANY;
    if (t.kind === 'any') flat.push(...t.of);
    else if (t.kind !== 'never') flat.push(t);
  }
  const seen = new Map(flat.map((t) => [typeKey(t), t]));
  const of = [...seen.values()];
  if (of.length === 0) return NEVER;
  return of.length === 1 ? of[0] : { kind: 'any', of };
}

// The ground value of a term, or null when it is not ground.
export function ground(term) {
  if (term === null || term === undefined) return null;
  if (term.kind === 'Scalar') return { value: term.value };
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    const items = term.items.map(ground);
    if (items.some((item) => item === null)) return null;
    const values = items.map((item) => item.value);
    return { value: term.kind === 'ArrayTerm' ? arrayOf(values) : setOf(values) };
  }
  if (term.kind === 'ObjectTerm') {
    const pairs = [];
    for (const [key, value] of term.entries) {
      const k = ground(key);
      const v = ground(value);
      if (k === null || v === null) return null;
      pairs.push([k.value, v.value]);
    }
    return { value: objectOf(pairs) };
  }
  return null;
}

export function overlaps(a, b) {
  if (a.kind === 'never' || b.kind === 'never') return true;
  if (a.kind === 'any') return a.of.length === 0 || a.of.some((member) => overlaps(member, b));
  if (b.kind === 'any') return b.of.length === 0 || b.of.some((member) => overlaps(a, member));
  if (SCALARS.has(a.kind) || SCALARS.has(b.kind)) return a.kind === b.kind;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'set') return overlaps(a.of, b.of);
  if (a.kind === 'array') return overlapsArray(a, b);
  return overlapsObject(a, b);
}

function overlapsArray(a, b) {
  if (a.static !== null && b.static !== null) {
    return a.static.length === b.static.length
      && a.static.every((item, i) => overlaps(item, b.static[i]));
  }
  if (a.static !== null) return a.static.every((item) => overlaps(item, b.dynamic));
  if (b.static !== null) return b.static.every((item) => overlaps(a.dynamic, item));
  return overlaps(a.dynamic, b.dynamic);
}

function overlapsObject(a, b) {
  if (a.static !== null && b.static !== null) {
    if (a.static.length !== b.static.length) return false;
    return a.static.every((field) => {
      const other = b.static.find((f) => equal(f.key, field.key));
      return other !== undefined && overlaps(field.value, other.value);
    });
  }
  const fits = (fields, dynamic) => fields.every((field) => overlaps(valueType(field.key), dynamic.key)
    && overlaps(field.value, dynamic.value));
  if (a.static !== null) return fits(a.static, b.dynamic);
  if (b.static !== null) return fits(b.static, a.dynamic);
  return overlaps(a.dynamic.key, b.dynamic.key) && overlaps(a.dynamic.value, b.dynamic.value);
}

// The type of a value taken from a collection of type `t`; NEVER for a known scalar.
export function elementType(t) {
  switch (t.kind) {
    case 'any': return t.of.length === 0 ? ANY : unionOf(t.of.map(elementType));
    case 'array': return t.static !== null ? unionOf(t.static) : t.dynamic;
    case 'set': return t.of;
    case 'object':
      return t.static !== null ? unionOf(t.static.map((f) => f.value)) : t.dynamic.value;
    default: return NEVER;
  }
}

// The type of a key of a collection of type `t`; NEVER for a known scalar or empty literal.
export function keyType(t) {
  switch (t.kind) {
    case 'any': return t.of.length === 0 ? ANY : unionOf(t.of.map(keyType));
    case 'array': return t.static !== null && t.static.length === 0 ? NEVER : scalar('number');
    case 'set': return t.of;
    case 'object':
      return t.static !== null
        ? unionOf(t.static.map((f) => valueType(f.key)))
        : t.dynamic.key;
    default: return NEVER;
  }
}

// The type of `t[key]` for a ground key, or of `t[_]` when `key` is null.
export function selectType(t, key) {
  if (key === null) return elementType(t);
  if (t.kind === 'any') {
    return t.of.length === 0 ? ANY : unionOf(t.of.map((member) => selectType(member, key)));
  }
  if (t.kind === 'array') {
    if (t.static === null) return t.dynamic;
    const index = typeName(key) === 'number' && /^-?\d+$/.test(key.text) ? Number(key.text) : -1;
    return t.static[index] ?? NEVER;
  }
  if (t.kind === 'object') {
    if (t.static === null) return t.dynamic.value;
    return t.static.find((f) => equal(f.key, key))?.value ?? NEVER;
  }
  if (t.kind === 'set') return valueType(key);
  return NEVER;
}

