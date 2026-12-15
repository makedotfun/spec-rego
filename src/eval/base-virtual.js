// L020-base-virtual: Virtual over base documents: base data and rules under one path, merged
// (DESIGN.md "Rules and documents"). The document at a rule-tree node with no rules of its own is
// its extent (L019's object of child documents) merged over the base document at the same path:
// objects merge key by key, recursively, the virtual side standing where the two cannot both
// stand; an empty extent leaves the base document as it is, and a non-object base document under
// a non-empty extent gives way to the extent. A variable segment over such a node ranges over the
// merged document's keys, base and virtual alike, and the ref walks on from each key with the
// child node and the base child together, so a base branch keeps the store's lookup and a virtual
// branch its rule values. A ref that reaches a node holding rules is handed back to the
// evaluation below (the rule kinds' own evaluators answer there), spelled with the keys already
// traversed as constants; a function node is no document, so only its base value, if any, shows.

import { writtenKey } from '../compiler/modules.js';
import { evaluate, intercept } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { compare, isArray, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, walkWithStep } from './eval/lookup.js';
import { extentOf } from './eval/rules.js';

/** The extent `ext` merged over the base document `base`, as the header describes. */
function deepMerge(base, ext) {
  if (!isObject(ext) || ext.size === 0) return isObject(ext) ? base : ext;
  if (!isObject(base)) return ext;
  const pairs = new Map(base.entries().map(([k, v]) => [keyOf(k), [k, v]]));
  for (const [k, v] of ext.entries()) {
    const under = base.get(k);
    pairs.set(keyOf(k), [k, under === undefined ? v : deepMerge(under, v)]);
  }
  return objectOf([...pairs.values()]);
}

// The object rule kind's whole value, asked through the cache as the landed partial-object leaf
// asks it, so an extent built here sees children merged into an object rule's value and its key
// conflict, even when no earlier ref installed that leaf's cache wrapper on this context.
const hooked = new WeakSet();

function hookObjectCache(ctx) {
  if (hooked.has(ctx) || ctx.cache === undefined) return;
  hooked.add(ctx);
  const inner = ctx.cache.has.bind(ctx.cache);
  ctx.cache.has = (rs) => {
    if (rs !== null && typeof rs === 'object' && rs.kind === 'object' && ctx.cache.get(rs) === undefined) {
      ctx.cache.set(rs, ruleOf('object').value(rs, ctx));
      return true;
    }
    return inner(rs);
  };
}

/** The document of the rule-tree `node` with the base document `base` merged under it. */
function mergedDocument(base, node, ctx) {
  hookObjectCache(ctx);
  const ext = extentOf(node, ctx);
  return base === undefined ? ext : deepMerge(base, ext);
}

defineHook('merge', (base, node, ctx) => mergedDocument(base, node, ctx));

// Refs this leaf spells to hand a rule node back to the evaluation below; they pass straight
// through this intercept when they come round again.
const spelled = new WeakSet();
const DATA = { kind: 'Var', name: 'data', text: 'data' };
const constant = (value) => ({ kind: 'Scalar', value, text: '' });

function* delegate(prefix, path, at, env) {
  const ref = { kind: 'Ref', head: DATA, path: [...prefix.map(constant), ...path.slice(at)], text: '' };
  spelled.add(ref);
  yield* evaluate(ref, env);
}

// The keys a variable segment ranges over at a node with no rules: the merged document's keys.
// An empty extent over a base array leaves the array, whose keys are its indices.
function mergedKeys(base, node, ctx) {
  hookObjectCache(ctx);
  const ext = extentOf(node, ctx);
  if (ext.size === 0 && isArray(base)) return base.map((_, i) => num(i));
  const keys = new Map();
  if (isObject(base)) for (const k of base.keys()) keys.set(keyOf(k), k);
  for (const k of ext.keys()) keys.set(keyOf(k), k);
  return [...keys.values()].sort(compare);
}

const isOpenVar = (seg, env) => seg.kind === 'Var' && !env.isBound(seg.name);

// The [value, env] pairs of the ref segments `path` from `at` on, at the rule-tree `node` (or
// undefined) over the base value `base`; `prefix` holds the key values already traversed.
function* walk(node, base, prefix, path, at, env) {
  if (node !== undefined && node.rules !== null) {
    if (node.rules.kind === 'function' && node.children.size === 0) {
      yield* walkWithStep(base, path, at, env, baseStep);
    } else {
      yield* delegate(prefix, path, at, env);
    }
    return;
  }
  if (at === path.length) {
    if (node === undefined) {
      if (base !== undefined) yield [base, env];
    } else {
      yield [mergedDocument(base, node, env.ctx), env];
    }
    return;
  }
  if (node === undefined || node.children.size === 0) {
    yield* walkWithStep(base, path, at, env, baseStep);
    return;
  }
  const seg = path[at];
  if (isOpenVar(seg, env)) {
    for (const key of mergedKeys(base, node, env.ctx)) {
      const child = node.children.get(writtenKey(key));
      const under = base === undefined ? undefined : baseStep(base, key);
      yield* walk(child, under, [...prefix, key], path, at + 1, env.bind(seg.name, key));
    }
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    const child = node.children.get(writtenKey(key));
    const under = base === undefined ? undefined : baseStep(base, key);
    yield* walk(child, under, [...prefix, key], path, at + 1, e);
  }
}

intercept('node', 'Ref', (ref, env, next) => {
  if (spelled.has(ref) || ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  const tree = env.ctx.program.tree;
  if (tree === undefined || tree === null || tree.children.size === 0) return next();
  return walk(tree, env.ctx.data, [], ref.path, 0, env);
});
