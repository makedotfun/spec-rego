// L033-recursion: what is known of a variable where a `data` ref uses it, for the recursion stage's may-be
// edges (recursion.js): a variable bound in its body to a ground value or drawn from a ground collection
// ranges over known values, and a ref segment holding it can be ruled out as a rule's segment. Bindings are
// `=` and `:=` against a ground term or a known variable, an array pattern against a ground array, and
// membership over a ground domain (`some x in ["p", "q"]`, `x in ["p"]`, `k, v in obj`); a second binding
// narrows the first to their common values. A listed binding remembers the list it was drawn from, for the
// explanation OPA writes.

import { RegoNumber } from '../../core/number.js';
import { arrayOf, isNumber, keyOf, objectOf, setOf, typeName } from '../../core/value.js';

export const isWildcard = (name) => name.startsWith('_$');
// A segment's identity: numbers by their text, as the rule tree keys them (`p[1]` is not `p[1.0]`).
export const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));

/** The ground value of `term` as [value], or null where it is not ground. */
export function groundValue(term) {
  if (term === null || term === undefined) return null;
  if (term.kind === 'Scalar') return [term.value];
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    const values = term.items.map(groundValue);
    if (values.some((v) => v === null)) return null;
    const list = values.map(([v]) => v);
    return [term.kind === 'ArrayTerm' ? arrayOf(list) : setOf(list)];
  }
  if (term.kind === 'ObjectTerm') {
    const pairs = term.entries.map(([k, v]) => [groundValue(k), groundValue(v)]);
    if (pairs.some(([k, v]) => k === null || v === null)) return null;
    return [objectOf(pairs.map(([[k], [v]]) => [k, v]))];
  }
  return null;
}

// Record that variable `name` ranges over `values` (a list it was drawn from, when `listed`): a second
// binding narrows the first to their common values.
function setKnown(env, name, values, listed) {
  const prev = env.get(name);
  if (prev === undefined) {
    env.set(name, { values, listed });
    return;
  }
  const keys = new Set(values.map(segKey));
  env.set(name, { values: prev.values.filter((v) => keys.has(segKey(v))), listed: prev.listed || listed });
}

function bindPattern(env, term, values, listed) {
  if (term?.kind === 'Var' && !isWildcard(term.name)) setKnown(env, term.name, values, listed);
}

// The key and value variables of a membership over a ground domain: `some x in ["p", "q"]`, `k, v in obj`.
export function bindDomain(env, keyTerm, valueTerm, domain) {
  const ground = groundValue(domain);
  if (ground === null) return;
  const [value] = ground;
  if (Array.isArray(value)) {
    bindPattern(env, valueTerm, [...value], true);
    bindPattern(env, keyTerm, value.map((_, i) => new RegoNumber(String(i))), true);
  } else if (typeName(value) === 'set') {
    bindPattern(env, valueTerm, value.values(), true);
    bindPattern(env, keyTerm, value.values(), true);
  } else if (typeName(value) === 'object') {
    bindPattern(env, valueTerm, value.entries().map(([, v]) => v), true);
    bindPattern(env, keyTerm, value.keys(), true);
  }
}

// One side of an `=` or `:=` against the other: a variable bound to a ground value, an alias of a known
// variable, or an array pattern matched against a ground array.
function bindPair(env, a, b) {
  if (a?.kind === 'Var' && b?.kind === 'Var' && env.has(b.name)) {
    const known = env.get(b.name);
    setKnown(env, a.name, known.values, known.listed);
    return;
  }
  const ground = groundValue(b);
  if (ground === null) return;
  if (a?.kind === 'ArrayTerm' && Array.isArray(ground[0])) {
    a.items.forEach((item, i) => bindPair(env, item, { kind: 'Scalar', value: ground[0][i] }));
  } else bindPattern(env, a, ground, false);
}

/** What a body literal binds, recorded in `env` for the literals and the head that follow it. */
export function bindLiteral(env, lit) {
  if (lit.negated) return;
  if (lit.kind === 'SomeIn') {
    bindDomain(env, lit.key, lit.value, lit.domain);
    return;
  }
  if (lit.kind !== 'Expr' || lit.term.kind !== 'Call') return;
  const name = lit.term.target?.name;
  const args = lit.term.args;
  if (name === 'assign' || name === 'eq') {
    bindPair(env, args[0], args[1]);
    bindPair(env, args[1], args[0]);
  } else if (name === 'internal.member_2') bindDomain(env, null, args[0], args[1]);
  else if (name === 'internal.member_3') bindDomain(env, args[0], args[1], args[2]);
}

