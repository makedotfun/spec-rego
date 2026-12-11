// Unification of types (L035-type-check): variables bind, unions intersect, collections
// unify structurally, and a failed unify widens empty-collection placeholders to any and
// retries, as OPA's checker does. Bindings are journaled so a failed branch rolls back.

import { ANY, deref, scalarTypeOf } from './types.js';

const journal = [];

function bind(v, t) {
  journal.push(v);
  v.bound = t;
}

/** The journal's current length: a mark to roll back to. */
export function journalMark() {
  return journal.length;
}

/** Undoes every binding made since `mark`. */
export function rollback(mark) {
  while (journal.length > mark) journal.pop().bound = null;
}

/** Makes every binding since `mark` permanent by dropping its undo entry. */
export function commitJournal(mark) {
  journal.length = mark;
}

function collectPlaceholders(t, out, seen) {
  if (t.t === 'var') {
    if (t.placeholder) out.push(t);
    if (t.bound !== null) collectPlaceholders(t.bound, out, seen);
    return;
  }
  if (seen.has(t)) return;
  seen.add(t);
  if (t.t === 'array') {
    for (const e of t.elems ?? []) collectPlaceholders(e, out, seen);
    collectPlaceholders(t.of, out, seen);
  } else if (t.t === 'set') collectPlaceholders(t.of, out, seen);
  else if (t.t === 'object') {
    for (const v of t.entries?.values() ?? []) collectPlaceholders(v.type, out, seen);
    collectPlaceholders(t.keyOfT, out, seen);
    collectPlaceholders(t.valOf, out, seen);
  } else if (t.t === 'union') for (const e of t.of) collectPlaceholders(e, out, seen);
}

const pairIds = new WeakMap();
let pairSeq = 0;

function pairKey(a, b) {
  for (const x of [a, b]) if (!pairIds.has(x)) pairIds.set(x, pairSeq++);
  return `${pairIds.get(a)}:${pairIds.get(b)}`;
}

/**
 * Whether types `a` and `b` unify, binding variables as they go. A failure leaves the
 * bindings it made in place; the caller rolls back to its mark when it matters. A failure
 * that runs through an empty set's placeholder widens the placeholder to any and retries:
 * OPA's checker does not report a match error through an empty set's element type.
 */
export function unify(a, b) {
  if (unifyInner(a, b, new Set())) return true;
  const placeholders = [];
  collectPlaceholders(a, placeholders, new Set());
  collectPlaceholders(b, placeholders, new Set());
  if (placeholders.length === 0) return false;
  for (const ph of placeholders) if (ph.bound !== ANY) bind(ph, ANY);
  return unifyInner(a, b, new Set());
}

function bindVarSide(a, b) {
  if (a.t === 'var' && a.placeholder && b.t !== 'var') return true;
  if (b.t === 'var' && b.placeholder && a.t !== 'var') return true;
  if (a === b) return true;
  if (a.t === 'var') {
    bind(a, b);
    return true;
  }
  if (b.t === 'var') {
    bind(b, a);
    return true;
  }
  return null;
}

function unifyInner(a, b, seen) {
  a = deref(a);
  b = deref(b);
  const pre = bindVarSide(a, b);
  if (pre !== null) return pre;
  if (a.t === 'function' || b.t === 'function') return a.t === b.t;
  if (a.t === 'any' || b.t === 'any') return true;
  if (a.t === 'union' || b.t === 'union') return unifyUnion(a, b, seen);
  if (a.t !== b.t) return false;
  const key = pairKey(a, b);
  if (seen.has(key)) return true;
  seen.add(key);
  if (a.t === 'array') return unifyArray(a, b, seen);
  if (a.t === 'set') return unifyInner(a.of, b.of, seen);
  if (a.t === 'object') return unifyObject(a, b, seen);
  return true;
}

function unifyUnion(a, b, seen) {
  const members = a.t === 'union' ? a.of : b.of;
  const other = a.t === 'union' ? b : a;
  if (other.t === 'union') {
    return members.some((m) => other.of.some((o) => tryUnify(m, o, seen)));
  }
  return members.some((m) => tryUnify(m, other, seen));
}

function tryUnify(a, b, seen) {
  const mark = journalMark();
  if (unifyInner(a, b, new Set(seen))) return true;
  rollback(mark);
  return false;
}

function unifyArray(a, b, seen) {
  if (a.elems !== null && b.elems !== null) {
    return a.elems.length === b.elems.length && a.elems.every((e, i) => unifyInner(e, b.elems[i], seen));
  }
  if (a.elems !== null) return a.elems.every((e) => unifyInner(e, b.of, seen));
  if (b.elems !== null) return b.elems.every((e) => unifyInner(a.of, e, seen));
  return unifyInner(a.of, b.of, seen);
}

function keyTypeOfKey(key) {
  return scalarTypeOf(key);
}

function unifyObject(a, b, seen) {
  const aEntries = a.entries ?? new Map();
  const bEntries = b.entries ?? new Map();
  for (const [k, v] of aEntries) {
    const other = bEntries.get(k);
    if (other !== undefined) {
      if (!unifyInner(v.type, other.type, seen)) return false;
    } else if (b.dyn) {
      if (!unifyInner(keyTypeOfKey(v.key), b.keyOfT, seen)) return false;
      if (!unifyInner(v.type, b.valOf, seen)) return false;
    } else if (!a.optStatic) return false;
  }
  for (const [k, v] of bEntries) {
    if (aEntries.has(k)) continue;
    if (a.dyn) {
      if (!unifyInner(keyTypeOfKey(v.key), a.keyOfT, seen)) return false;
      if (!unifyInner(v.type, a.valOf, seen)) return false;
    } else if (!b.optStatic) return false;
  }
  if (a.dyn && b.dyn) {
    return unifyInner(a.keyOfT, b.keyOfT, seen) && unifyInner(a.valOf, b.valOf, seen);
  }
  return true;
}
