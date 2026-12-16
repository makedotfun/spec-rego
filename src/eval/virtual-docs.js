// L019-virtual-docs: Virtual documents (DESIGN.md "Rules and documents"): a ref that stops above rules reads
// the package as an object, and a variable segment in a `data` ref ranges over the documents under it, at any
// depth of the rule tree: `data[x]`, `data.a[x].p`, `data.test[x]` where `test` holds a sub-package beside its
// rules. The extent of a node is an object of every child's document, a function child and a child whose
// document is undefined left out. A variable segment binds each key of that extent (merged with the base
// document's keys at the same place) in OPA's key order, and the rest of the ref walks on from there; a ground
// segment descends into the child and the base document alike. Refs with no unbound variable segment are the
// evaluation core's, as are refs under a `with data` replacement.

import { evaluate, intercept } from '../core/eval.js';
import { defineHook } from '../core/registry.js';
import { childOf } from '../core/rule-tree.js';
import { askRule, entriesOf } from '../core/rule-values.js';
import { compare, isArray, isNumber, isObject, isString, keyOf, objectOf } from '../core/value.js';

// The document a tree node contributes: its rule set's value (a function's is no document), or the extent of
// its children.
function nodeDocument(node, ctx) {
  if (node.rules === null) return extent(node, ctx);
  if (node.rules.kind === 'function') return undefined;
  return askRule(node.rules.kind, 'value', node.rules, ctx);
}

/** The extent of `node`: an object of every child's document that is defined. */
function extent(node, ctx) {
  const pairs = [];
  for (const child of node.children.values()) {
    const value = nodeDocument(child, ctx);
    if (value !== undefined) pairs.push([child.key, value]);
  }
  return objectOf(pairs);
}

defineHook('extent', extent);

// The base document's value at `key`, as OPA's store reads it: an array by a number index or its text, an
// object by a string key or a number's text.
function baseStep(base, key) {
  if (isArray(base)) {
    const text = isNumber(key) ? key.text : isString(key) ? key : null;
    if (text === null || !/^[+-]?(\d+(\.0*)?|\.0+)$/.test(text)) return undefined;
    const idx = Number(text);
    return Number.isInteger(idx) && idx >= 0 && idx < base.length ? base[idx] : undefined;
  }
  if (isObject(base)) {
    if (isString(key)) return base.get(key);
    if (isNumber(key)) return base.get(key.text);
  }
  return undefined;
}

// The keys a variable segment ranges over at `node` over base document `base`: the base document's keys and
// the node's child keys (a function child is no document), each once, in OPA's order.
function branchKeys(node, base) {
  const byKey = new Map();
  for (const [key] of entriesOf(base)) byKey.set(keyOf(key), key);
  for (const child of node?.children.values() ?? []) {
    if (child.rules?.kind !== 'function') byKey.set(keyOf(child.key), child.key);
  }
  return [...byKey.values()].sort(compare);
}

// The [value, env] pairs of the rest of a ref, `path` from `idx`, walked in the known value `value`.
function* walkValue(value, path, idx, env) {
  if (value === undefined) return;
  const head = { kind: 'Scalar', value, text: '' };
  yield* evaluate({ kind: 'Ref', head, path: path.slice(idx), text: '' }, env);
}

// The document at a node over a base document, the base merged under the extent.
function document(node, base, ctx) {
  if (node === undefined) return base;
  if (node.rules !== null) return nodeDocument(node, ctx);
  const ext = extent(node, ctx);
  if (base === undefined) return ext;
  if (!isObject(base)) return ext.size === 0 ? base : ext;
  const pairs = [...base.entries()];
  for (const [key, value] of ext.entries()) {
    const under = base.get(key);
    pairs.push([key, isObject(under) && isObject(value) ? documentMerge(under, value) : value]);
  }
  return objectOf(pairs);
}

// Two documents merged, the virtual one's keys over the base one's, objects merging one level down.
function documentMerge(base, ext) {
  const pairs = [...base.entries()];
  for (const [key, value] of ext.entries()) pairs.push([key, value]);
  return objectOf(pairs);
}

// The [value, env] pairs of `path` from `idx` at tree `node` over base document `base`.
function* walk(node, base, path, idx, env) {
  if (idx === path.length) {
    const doc = document(node, base, env.ctx);
    if (doc !== undefined) yield [doc, env];
    return;
  }
  if (node?.rules != null) {
    const rs = node.rules;
    if (rs.kind === 'object') {
      const seg = path[idx];
      if (!(seg.kind === 'Var' && !env.isBound(seg.name))) {
        for (const [key, e] of evaluate(seg, env)) {
          const hit = askRule('object', 'lookup', rs, key, e.ctx);
          if (hit !== undefined) yield* walkValue(hit, path, idx + 1, e);
          else yield* walk(childOf(node, key), baseStep(base, key), path, idx + 1, e);
        }
        return;
      }
    }
    yield* walkValue(nodeDocument(node, env.ctx), path, idx, env);
    return;
  }
  const seg = path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    for (const key of branchKeys(node, base)) {
      yield* walk(childOf(node, key), baseStep(base, key), path, idx + 1, env.bind(seg.name, key));
    }
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    yield* walk(childOf(node, key), baseStep(base, key), path, idx + 1, e);
  }
}

intercept('node', 'Ref', (term, env, next) => {
  if (term.head.kind !== 'Var' || term.head.name !== 'data' || env.isBound('data')) return next();
  if (env.ctx.overrides?.withData !== undefined) return next();
  if (!term.path.some((seg) => seg.kind === 'Var' && !env.isBound(seg.name))) return next();
  return walk(env.ctx.program.tree, env.ctx.data, term.path, 0, env);
});
