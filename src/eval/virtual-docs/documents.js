// L019-virtual-docs: whole documents through the landed rule evaluators (see ../virtual-docs.js).
//
// Materialising a document must never use the seed's reduced evaluators: its partial-object value keeps the
// first value of a key and drops child documents, so a variable segment reaching a partial object before any
// ground ref has run (data.test.p[k] as the query's first ref) would swallow L010's key conflict. The object
// and ref evaluators answer through a wrapper they put on the context cache when their own ref handling
// runs; ensureDocumentCache puts the same demand on the cache first.

import { CODES, regoError } from '../../core/errors.js';
import { defineHook, ruleOf } from '../../core/registry.js';
import { childOf } from '../../core/rule-tree.js';
import { equal, isObject, objectOf } from '../../core/value.js';

const CONFLICT = 'object keys must be unique';

// The landed evaluator that answers a whole rule set of `rs`'s kind through the cache, or null: a partial
// object (L010), or a ref-head set (L018, which also answers a set mixing object and ref rules). Complete
// and partial-set sets are already answered by the context cache itself.
function wholeEntry(rs) {
  if (rs === null || typeof rs !== 'object') return null;
  const ref = rs.kind === 'ref' || rs.kinds?.has('ref') === true;
  if (!ref && rs.kind !== 'object') return null;
  const entry = ruleOf(ref ? 'ref' : 'object');
  return entry !== null && typeof entry === 'object' && typeof entry.value === 'function' ? entry : null;
}

export const isRefSet = (rs) => rs !== null && rs !== undefined
  && (rs.kind === 'ref' || rs.kinds?.has('ref') === true);

const demandedCaches = new WeakSet();

export function ensureDocumentCache(ctx) {
  if (demandedCaches.has(ctx.cache)) return;
  demandedCaches.add(ctx.cache);
  const cache = ctx.cache;
  const wasCached = cache.has.bind(cache);
  cache.has = function hasDocument(rs) {
    if (wasCached(rs)) return true;
    const evaluator = wholeEntry(rs);
    if (evaluator === null) return false;
    const value = evaluator.value(rs, ctx);
    cache.set(rs, value);
    return true;
  };
}

// The whole value of the rule set `rs` under `ctx`, or undefined: a function is no document. A complete set
// no definition answers takes its default (L008), even if it was cached as undefined before that leaf's
// cache wrapper was installed.
export function wholeValue(rs, ctx) {
  if (rs.kind === 'function') return undefined;
  ensureDocumentCache(ctx);
  let value;
  if (ctx.cache.has(rs)) value = ctx.cache.get(rs);
  else {
    const entry = ruleOf(rs.kind);
    value = entry !== null && typeof entry === 'object' && typeof entry.value === 'function'
      ? entry.value(rs, ctx)
      : undefined;
  }
  if (value === undefined && rs.kind === 'complete' && rs.default !== null && rs.default !== undefined) {
    const entry = ruleOf('default');
    if (entry !== null && typeof entry === 'object' && typeof entry.value === 'function') {
      value = entry.value(rs, ctx);
      if (value !== undefined) ctx.cache.set(rs, value);
    }
  }
  return value;
}

/** The extent of `node`: an object of every child's virtual document, undefined children absent. */
export function extent(node, ctx) {
  const pairs = [];
  for (const child of node.children.values()) {
    const doc = child.rules !== null ? wholeValue(child.rules, ctx) : extent(child, ctx);
    if (doc !== undefined) pairs.push([child.key, doc]);
  }
  return objectOf(pairs);
}

defineHook('extent', extent);

export const childDocument = (child, ctx) => (child.rules !== null
  ? wholeValue(child.rules, ctx)
  : extent(child, ctx));

/**
 * The virtual document `doc` with the base document `base` merged under it at this node, as the seed's
 * mergeDocs merges it: base keys the virtual document does not hold stand, a shared key's virtual document
 * stands whole, an empty virtual object leaves the base document standing, and an undefined virtual
 * document (a function, an undefined complete rule) is the base document. Deeper merging is L020's.
 */
export function mergeDocument(base, doc) {
  if (doc === undefined) return base;
  if (base === undefined) return doc;
  if (isObject(base) && isObject(doc)) {
    return doc.size === 0 ? base : objectOf([...base.entries(), ...doc.entries()]);
  }
  return isObject(doc) && doc.size === 0 ? base : doc;
}

// A ground key through a partial object, as L010 answers it: its lookup, and a child document at the same
// key must agree. Returns the hit, or undefined when the key is left to the child node.
export function objectHit(node, key, ctx) {
  const entry = ruleOf('object');
  const hit = entry !== null && typeof entry === 'object' && typeof entry.lookup === 'function'
    ? entry.lookup(node.rules, key, ctx)
    : undefined;
  if (hit === undefined) return undefined;
  const child = childOf(node, key);
  if (child !== undefined) {
    const doc = childDocument(child, ctx);
    if (doc !== undefined && !equal(hit, doc)) throw regoError(CODES.evalConflict, CONFLICT);
  }
  return hit;
}
