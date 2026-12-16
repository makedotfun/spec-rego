// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs
// over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// The extent of a rule-tree node is an object of every child's document: a child holding rules contributes its
// rule set's value (a function contributes nothing, an undefined complete rule is absent, an empty partial set or
// object is present as [] or {}), and a child holding no rules contributes its own extent, {} for an empty
// package. The base document is not part of an extent; merging it under the virtual document is L020's hook.
//
// A ref segment that is an unbound variable (or a pattern with unbound names) over a virtual node ranges over
// the keys of that node's document, nested packages included: data.a[x].p binds x to each child package of a
// in turn. The evaluation core's reduced walk only iterates the base document there, so this leaf intercepts
// data refs whose first unbound segment sits at or below a rule-tree node: it takes the document at the ground
// prefix before that segment (rules, extents and the base document as the core merges them) and walks the rest
// of the ref into that value, binding the variable to each key. Ground refs, and refs whose unbound segment
// sits in the base document alone, are left to the core.
//
// Materialising that document must go through the landed rule evaluators, never the seed's reduced ones: the
// seed's partial-object value keeps the first value of a key and drops child documents, so a variable segment
// that reaches a partial object before any ground ref has run (data.test.p[k] as the query's first ref) would
// swallow L010's key conflict. The object and ref evaluators answer through a wrapper they put on the context
// cache when their own ref handling runs; this leaf puts the same wrapper on before it materialises a document,
// and reads a ground key through a partial object with L010's lookup, child-document conflict included.

import { CODES, regoError } from '../core/errors.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { bareNames } from '../core/iteration.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { childOf, nodeAt } from '../core/rule-tree.js';
import { entriesOf } from '../core/rule-values.js';
import { equal, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';
import { mergeDocs } from './eval/rules.js';

const CONFLICT = 'object keys must be unique';
const DELEGATE = Object.freeze({});

// The landed evaluator that answers a whole rule set of `rs`'s kind through the cache, or null: a partial
// object (L010), or a ref-head set (L018, which also answers a set mixing object and ref rules). Complete and
// partial-set sets are already answered by the context cache itself.
function wholeEntry(rs) {
  if (rs === null || typeof rs !== 'object') return null;
  const ref = rs.kind === 'ref' || rs.kinds?.has('ref') === true;
  if (!ref && rs.kind !== 'object') return null;
  const entry = ruleOf(ref ? 'ref' : 'object');
  return entry !== null && typeof entry === 'object' && typeof entry.value === 'function' ? entry : null;
}

// The context cache computes complete and partial-set values itself, but a partial-object or ref-head set is
// answered only once its own leaf has put a wrapper on the cache, which happens when that leaf's ref handling
// runs. This leaf materialises documents before that can happen, so it puts the same demand on the cache first:
// asking whether a set is cached computes it with its landed evaluator.
const demandedCaches = new WeakSet();

function ensureDocumentCache(ctx) {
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

// The whole value of the rule set `rs` under `ctx`, or undefined: a function is no document.
function wholeValue(rs, ctx) {
  if (rs.kind === 'function') return undefined;
  ensureDocumentCache(ctx);
  if (ctx.cache.has(rs)) return ctx.cache.get(rs);
  const entry = ruleOf(rs.kind);
  return entry !== null && typeof entry === 'object' && typeof entry.value === 'function'
    ? entry.value(rs, ctx)
    : undefined;
}

/** The extent of `node`: an object of every child's virtual document, undefined children absent. */
function extent(node, ctx) {
  const pairs = [];
  for (const child of node.children.values()) {
    const doc = child.rules !== null ? wholeValue(child.rules, ctx) : extent(child, ctx);
    if (doc !== undefined) pairs.push([child.key, doc]);
  }
  return objectOf(pairs);
}

defineHook('extent', extent);

// The document at the ground `keys` under `env`, as the core's ground walk answers it, except that a ground key
// through a partial object is read with L010's lookup (its conflict, and a child document at the same key must
// agree), and a path through a ref-head set is left to the core (DELEGATE), whose ground-prefix filtering
// keeps sibling-branch conflicts from being raised.
function documentAt(keys, env) {
  const { ctx } = env;
  let node = ctx.program.tree;
  let base = ctx.data;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (node === undefined) return stepValue(base, keys, i, baseStep);
    if (node.rules !== null) {
      const rs = node.rules;
      if (rs.kind === 'ref' || rs.kinds?.has('ref') === true) return DELEGATE;
      if (rs.kind !== 'object') return stepValue(wholeValue(rs, ctx), keys, i, valueStep);
      const entry = ruleOf('object');
      const hit = entry !== null && typeof entry === 'object' && typeof entry.lookup === 'function'
        ? entry.lookup(rs, key, ctx)
        : undefined;
      const child = childOf(node, key);
      if (hit !== undefined) {
        let childDoc;
        if (child !== undefined) childDoc = child.rules !== null ? wholeValue(child.rules, ctx) : extent(child, ctx);
        if (childDoc !== undefined && !equal(hit, childDoc)) throw regoError(CODES.evalConflict, CONFLICT);
        return stepValue(hit, keys, i + 1, valueStep);
      }
      node = child;
    } else {
      node = childOf(node, key);
    }
    base = base !== undefined ? baseStep(base, key) : undefined;
  }
  if (node === undefined) return base;
  if (node.rules !== null) return wholeValue(node.rules, ctx);
  return base !== undefined ? mergeDocs(base, node, ctx) : extent(node, ctx);
}

function stepValue(value, keys, from, step) {
  let cur = value;
  for (let i = from; i < keys.length && cur !== undefined; i += 1) cur = step(cur, keys[i]);
  return cur;
}

// The ground prefix of `path` before its first segment with an unbound name, as key values, or null when a
// segment before it does not evaluate to exactly the keys walked (the core then answers), or when no segment
// is unbound. `env` is the environment the prefix was read under.
function groundPrefix(path, env) {
  const keys = [];
  for (let i = 0; i < path.length; i += 1) {
    const seg = path[i];
    if (bareNames([seg]).some((name) => !env.isBound(name))) return { keys, index: i, env };
    const values = [...evaluate(seg, env)];
    if (values.length !== 1) return null;
    keys.push(values[0][0]);
    env = values[0][1];
  }
  return null;
}

// Walk `path` from `index` into the value `doc`: an unbound segment ranges over doc's keys, matched against
// the segment so a pattern binds what it holds; any other segment steps by value.
function* walkValue(doc, path, index, env) {
  if (index === path.length) {
    if (doc !== undefined) yield [doc, env];
    return;
  }
  const seg = path[index];
  if (bareNames([seg]).some((name) => !env.isBound(name))) {
    for (const [key, value] of entriesOf(doc)) {
      for (const bound of match(seg, key, env)) yield* walkValue(value, path, index + 1, bound);
    }
    return;
  }
  yield* walkWithStep(doc, path, index, env, valueStep);
}

function* evalVirtualRef(ref, env, next) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return yield* next();
  ensureDocumentCache(env.ctx);
  const prefix = groundPrefix(ref.path, env);
  if (prefix === null) return yield* next();
  const node = nodeAt(env.ctx.program.tree, prefix.keys);
  if (node === undefined || (node.rules === null && node.children.size === 0 && prefix.keys.length > 0)) {
    return yield* next();
  }
  const doc = documentAt(prefix.keys, prefix.env);
  if (doc === DELEGATE) return yield* next();
  yield* walkValue(doc, ref.path, prefix.index, prefix.env);
}

intercept('node', 'Ref', evalVirtualRef);
