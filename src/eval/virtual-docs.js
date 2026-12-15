// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs over
// the rule tree, dynamic dispatch (DESIGN.md "Rules and documents"). The extent hook materialises a rule-tree node
// as an object of its children's documents; the Ref wrapper walks variable segments over the tree lazily, child by
// child, so dynamic dispatch (data[k].allow) evaluates only the documents the rest of the ref actually reads.

import { writtenKey } from '../compiler/modules.js';
import { evaluate } from '../core/eval.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { compare, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkData, walkWithStep } from './eval/lookup.js';
import { ruleSetValue } from './eval/rules.js';

const extentCaches = new WeakMap();
const refWrappers = new WeakMap();

// The document one tree node contributes: its rule set's value (functions contribute nothing, as they are not
// documents), or the extent of its children. Undefined when the rule set is undefined.
function nodeDocument(node, ctx) {
  if (node.rules === null) return extent(node, ctx);
  if (node.rules.kind === 'function') return undefined;
  if (node.rules.kind === 'object') {
    const object = ruleOf('object');
    if (object !== undefined && typeof object.value === 'function') return object.value(node.rules, ctx);
  }
  return ruleSetValue(node.rules, ctx);
}

/** The extent of a tree node: an object of every defined child's document, in OPA's key order. */
function extent(node, ctx) {
  let cache = extentCaches.get(ctx);
  if (cache === undefined) {
    cache = new Map();
    extentCaches.set(ctx, cache);
  }
  if (cache.has(node)) return cache.get(node);
  const pairs = [];
  for (const child of node.children.values()) {
    const value = nodeDocument(child, ctx);
    if (value !== undefined) pairs.push([child.key, value]);
  }
  const doc = objectOf(pairs);
  cache.set(node, doc);
  return doc;
}

// Candidate keys for a variable segment over `node` merged with the base document `base`: every virtual child and
// every base key, one entry per key (a virtual key and the base key of the same text are one entry, the virtual
// key standing), in OPA's order. Each entry is [key, child node or undefined, base value or undefined].
function candidates(node, base) {
  const byText = new Map();
  const idOf = (key) => (isObject(key) || Array.isArray(key) ? keyOf(key) : `t:${String(key)}`);
  if (isObject(base)) {
    for (const [key, value] of base.entries()) byText.set(idOf(key), [key, undefined, value]);
  }
  for (const child of node.children.values()) {
    const baseChild = base !== undefined ? baseStep(base, child.key) : undefined;
    byText.set(idOf(child.key), [child.key, child, baseChild]);
  }
  return [...byText.values()].sort((a, b) => compare(a[0], b[0]));
}

function* walkObjectRule(node, base, path, idx, env) {
  const seg = path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    const value = nodeDocument(node, env.ctx);
    if (value !== undefined) yield* walkWithStep(value, path, idx, env, valueStep);
    return;
  }
  const object = ruleOf('object');
  for (const [key, e] of evaluate(seg, env)) {
    const hit = object !== undefined && typeof object.lookup === 'function'
      ? object.lookup(node.rules, key, e.ctx)
      : undefined;
    if (hit !== undefined) {
      yield* walkWithStep(hit, path, idx + 1, e, valueStep);
    } else {
      const child = node.children.get(writtenKey(key));
      const baseChild = base !== undefined ? baseStep(base, key) : undefined;
      yield* walk(child, baseChild, path, idx + 1, e);
    }
  }
}

function* walkRules(node, base, path, idx, env) {
  if (node.rules.kind === 'object') {
    yield* walkObjectRule(node, base, path, idx, env);
    return;
  }
  const value = nodeDocument(node, env.ctx);
  if (value !== undefined) {
    yield* walkWithStep(value, path, idx, env, valueStep);
  } else if (base !== undefined) {
    yield* walkWithStep(base, path, idx, env, baseStep);
  }
}

// Walk `path[idx:]` over the rule-tree `node` and the base document `base` at the same place, binding variable
// segments over the merged keys. Ground segments and the end of the ref go through the evaluation core's walk, so
// extents, merges and rule values keep their one implementation.
function* walk(node, base, path, idx, env) {
  if (idx === path.length || node === undefined) {
    yield* walkData(path, idx, node, base, env);
    return;
  }
  if (node.rules !== null) {
    yield* walkRules(node, base, path, idx, env);
    return;
  }
  const seg = path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    if (node.children.size === 0) {
      yield* walkData(path, idx, node, base, env);
      return;
    }
    for (const [key, child, baseChild] of candidates(node, base)) {
      yield* walk(child, baseChild, path, idx + 1, env.bind(seg.name, key));
    }
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    const child = node.children.get(writtenKey(key));
    const baseChild = base !== undefined ? baseStep(base, key) : undefined;
    yield* walk(child, baseChild, path, idx + 1, e);
  }
}

// The Ref evaluator with variable segments over the rule tree: a data ref holding an unbound variable segment
// walks the tree as above; every other ref is the evaluation core's.
function wrapRef(origEvalRef) {
  let wrapped = refWrappers.get(origEvalRef);
  if (wrapped !== undefined) return wrapped;
  wrapped = function* evalRefVirtual(node, env) {
    const dynamic = node.head.kind === 'Var' && node.head.name === 'data' && !env.isBound('data')
      && node.path.some((seg) => seg.kind === 'Var' && !env.isBound(seg.name));
    if (dynamic) {
      yield* walk(env.ctx.program.tree, env.ctx.data, node.path, 0, env);
      return;
    }
    yield* origEvalRef(node, env);
  };
  refWrappers.set(origEvalRef, wrapped);
  return wrapped;
}

extent.wrapRef = wrapRef;
defineHook('extent', extent);
