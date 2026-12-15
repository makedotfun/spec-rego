// L033-recursion: what a rule body pins a variable to, for narrowing a dynamic ref segment
// (DESIGN.md "Leaves"): a ground assignment or equality, membership of a ground collection
// (`some x in ["policy", "other"]`), and the result type of a builtin call. A segment whose
// variable cannot take the value a cycle would need makes no edge; one that can, and came
// from a collection, is explained with the collection's values.

import { catalogueEntry } from '../../core/catalogue.js';
import { num } from '../../core/number.js';
import { textOf } from '../../core/text.js';
import { RegoObject, RegoSet, arrayOf, isNumber, keyOf, objectOf, setOf, typeName } from '../../core/value.js';

/** The tree/segment key of a value: numbers by their exact text, others by canonical key. */
export const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));

/** The ground value of a term, or undefined when the term is not ground. */
export function groundValue(term) {
  if (term === null || term === undefined) return undefined;
  switch (term.kind) {
    case 'Scalar': return term.value;
    case 'ArrayTerm': return collect(term.items, arrayOf);
    case 'SetTerm': return collect(term.items, setOf);
    case 'ObjectTerm': return objectValue(term.entries);
    case 'Template': return term.parts.every((p) => typeof p === 'string') ? term.parts.join('') : undefined;
    case 'Ref': return refValue(term);
    default: return undefined;
  }
}

// A ref into a ground composite: `[1][0]`, `{"a": 1}.a`.
function refValue(term) {
  let value = groundValue(term.head);
  for (const seg of term.path) {
    const key = groundValue(seg);
    if (value === undefined || key === undefined) return undefined;
    if (Array.isArray(value)) {
      const index = isNumber(key) && /^\d+$/.test(key.text) ? Number(key.text) : -1;
      value = value[index];
    } else if (value instanceof RegoObject) value = value.get(key);
    else if (value instanceof RegoSet) value = value.has(key) ? key : undefined;
    else return undefined;
  }
  return value;
}

function collect(items, make) {
  const values = items.map(groundValue);
  return values.includes(undefined) ? undefined : make(values);
}

function objectValue(entries) {
  const pairs = entries.map(([k, v]) => [groundValue(k), groundValue(v)]);
  return pairs.some(([k, v]) => k === undefined || v === undefined) ? undefined : objectOf(pairs);
}

/** The type names a term's value may have, or null when nothing narrows them. */
export function termTypes(term) {
  if (term === null || term === undefined) return null;
  const ground = groundValue(term);
  if (ground !== undefined) return new Set([typeOf(ground)]);
  switch (term.kind) {
    case 'ArrayTerm': case 'ArrayCompr': return new Set(['array']);
    case 'SetTerm': case 'SetCompr': return new Set(['set']);
    case 'ObjectTerm': case 'ObjectCompr': return new Set(['object']);
    case 'Template': return new Set(['string']);
    case 'Call': return callTypes(term);
    default: return null;
  }
}

const typeOf = typeName;

function typeKinds(type, out = new Set()) {
  if (type.kind === 'any') {
    if (!type.of || type.of.length === 0) return null;
    for (const member of type.of) if (typeKinds(member, out) === null) return null;
    return out;
  }
  out.add(type.kind);
  return out;
}

function callTypes(term) {
  if (term.target?.kind !== 'builtin') return null;
  const entry = catalogueEntry(term.target.name);
  return entry === undefined ? null : typeKinds(entry.decl.result);
}

// The [keys, values] a ground domain term iterates, or null when it is not ground.
function domainPairs(term) {
  const value = groundValue(term);
  if (value === undefined) return null;
  if (Array.isArray(value)) return [value.map((_, i) => num(i)), value];
  if (value instanceof RegoSet) {
    const items = value.values();
    return [items, items];
  }
  if (value instanceof RegoObject) {
    const entries = value.entries();
    return [entries.map(([k]) => k), entries.map(([, v]) => v)];
  }
  return null;
}

const isVar = (t) => t?.kind === 'Var';

/**
 * The narrowing facts of one rule definition, gathered by `visit` over its terms:
 * `known` maps a variable name to {values, listed} (the values it may take, and the
 * collection text when they came from membership), `types` to its possible type names.
 */
export class Narrowing {
  constructor() {
    this.known = new Map();
    this.types = new Map();
    this.links = [];
  }

  pin(name, values, listed = null) {
    const prev = this.known.get(name);
    if (prev === undefined) {
      this.known.set(name, { values: [...values], listed });
      return;
    }
    const keep = new Set(values.map(segKey));
    prev.values = prev.values.filter((v) => keep.has(segKey(v)));
    if (prev.listed === null) prev.listed = listed;
  }

  pinType(name, types) {
    if (types === null) return;
    const prev = this.types.get(name);
    this.types.set(name, prev === undefined ? types : new Set([...prev].filter((t) => types.has(t))));
  }

  member(keyTerm, valueTerm, domainTerm) {
    const pairs = domainPairs(domainTerm);
    if (pairs === null) return;
    const [keys, values] = pairs;
    const listed = (options) => textOf(arrayOf([...new Map(options.map((v) => [segKey(v), v])).values()]));
    if (isVar(valueTerm)) this.pin(valueTerm.name, values, listed(values));
    if (keyTerm !== null && keyTerm !== undefined && isVar(keyTerm)) {
      this.pin(keyTerm.name, keys, listed(keys));
    }
  }

  equate(a, b) {
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!isVar(x)) continue;
      const ground = groundValue(y);
      if (ground !== undefined) this.pin(x.name, [ground]);
      else if (isVar(y)) this.links.push([x.name, y.name]);
      else this.pinType(x.name, termTypes(y));
    }
  }

  visit(node) {
    if (node.kind === 'SomeIn' || node.kind === 'Every') {
      this.member(node.key, node.value, node.domain);
      return;
    }
    if (node.kind !== 'Call' || node.target?.kind !== 'builtin') return;
    const { name } = node.target;
    if (name === 'assign' || name === 'eq' || name === 'equal') this.equate(node.args[0], node.args[1]);
    else if (name === 'internal.member_2') this.member(null, node.args[0], node.args[1]);
    else if (name === 'internal.member_3') this.member(node.args[0], node.args[1], node.args[2]);
  }

  finish() {
    for (let round = 0; round < this.links.length; round += 1) {
      for (const [a, b] of this.links) {
        const ka = this.known.get(a);
        const kb = this.known.get(b);
        if (ka !== undefined && kb === undefined) this.known.set(b, { values: [...ka.values], listed: ka.listed });
        else if (kb !== undefined && ka === undefined) this.known.set(a, { values: [...kb.values], listed: kb.listed });
        else if (ka !== undefined && kb !== undefined) {
          this.pin(a, kb.values);
          this.pin(b, ka.values);
        }
        this.pinType(a, this.types.get(b) ?? null);
        this.pinType(b, this.types.get(a) ?? null);
      }
    }
    return this;
  }
}
