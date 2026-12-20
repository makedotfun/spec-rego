// L020-base-virtual: Virtual over base documents: base data and rules under one path, merged. Its row is in
// DESIGN.md "Leaves".
//
// Base data and virtual documents meet at the nodes above rules: a package (or the root, or a ground multi-segment
// head's prefix) whose path also holds a base object is the deep merge of the two, key by key, at every depth. A
// rule's own path holds no base value (that is the compile-time conflicting-rule error), so a defined rule stands
// alone, and a function, which is no document, leaves any base value at its name standing. An empty package over a
// base value is that value; a package with defined documents over a non-object base value is its own extent.
//
// The evaluation core's reduced walk merges only shallowly and iterates only the base side of a merged node, so this
// leaf stands in front of data refs (core/eval.js intercept) while they run through such nodes: a ref that ends at
// one answers the merged document, a variable segment there iterates the union of the base and virtual keys (each
// child's document worked out only when its key is reached), and a ground segment descends into the child it names.
// A ref that reaches a rule set or a purely base subtree is handed back untouched, as is every ref under a `with`
// data replacement, which L029-with-docs answers itself.

import { writtenKey } from '../compiler/modules.js';
import { evaluate, intercept } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineHook } from '../core/registry.js';
import { compare, isArray, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';
import { nodeDocument } from './eval/rules.js';

/**
 * The document of the rule-tree `node` merged over the base value `base` at its path (either may be undefined, but
 * not both): a rule set's value, a package's extent with the base object merged under it at every depth, or the
 * base value alone where the virtual side defines nothing.
 */
function mergedDocument(node, base, ctx) {
  if (node.rules !== null) {
    const value = nodeDocument(node, ctx);
    return value === undefined ? base : value;
  }
  const pairs = new Map();
  if (isObject(base)) {
    for (const [key, value] of base.entries()) pairs.set(keyOf(key), [key, value]);
  }
  for (const child of node.children.values()) {
    const childBase = base === undefined ? undefined : baseStep(base, child.key);
    const value = mergedDocument(child, childBase, ctx);
    if (value !== undefined) pairs.set(keyOf(child.key), [child.key, value]);
  }
  if (pairs.size === 0) return base === undefined ? objectOf([]) : base;
  return objectOf([...pairs.values()]);
}

defineHook('merge', (base, node, ctx) => mergedDocument(node, base, ctx));

// Refs this leaf builds to hand a rule set's subtree back to the evaluators behind it; they are not merged again.
const delegated = new WeakSet();

const constant = (value) => ({ kind: 'Scalar', value, text: '' });

// The [value, env] pairs of the rest of `ref` from segment `idx` on, under the rule-tree node `child` (which holds
// rules) reached by the ground keys `keys`: the whole ref, spelled with those keys, evaluated as the core does.
function* throughRule(ref, keys, idx, env) {
  const sub = { ...ref, path: [...keys.map(constant), ...ref.path.slice(idx)] };
  delegated.add(sub);
  yield* evaluate(sub, env);
}

// The entries a variable segment over the merged node `node` (base value `base`) iterates: the union of the base
// object's keys and the virtual children's keys, in compare() order, each as [key, child, childBase] with `child`
// undefined for a purely base key. A non-object base under a node with children contributes no keys (the extent is
// the document); under a childless node it is the document, and its own entries stand.
function mergedEntries(node, base) {
  if (!isObject(base) && node.children.size === 0) {
    return isArray(base) ? base.map((value, i) => [num(i), undefined, value]) : [];
  }
  const entries = new Map();
  if (isObject(base)) {
    for (const [key, value] of base.entries()) {
      entries.set(keyOf(key), [key, node.children.get(writtenKey(key)), value]);
    }
  }
  for (const child of node.children.values()) {
    const id = keyOf(child.key);
    if (!entries.has(id)) {
      entries.set(id, [child.key, child, base === undefined ? undefined : baseStep(base, child.key)]);
    }
  }
  return [...entries.values()].sort((a, b) => compare(a[0], b[0]));
}

// The [value, env] pairs of `ref` from segment `idx` on, at the merged node `node` with base value `base`, the
// ground keys `keys` having led here. `node` holds no rules; descending into a child that does, or into a purely
// base subtree, hands that remainder to the evaluators behind this leaf.
function* walkMerged(ref, idx, node, base, keys, env) {
  if (idx === ref.path.length) {
    yield [mergedDocument(node, base, env.ctx), env];
    return;
  }
  const seg = ref.path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    for (const [key, child, childBase] of mergedEntries(node, base)) {
      const bound = env.bind(seg.name, key);
      if (child === undefined) {
        yield* walkWithStep(childBase, ref.path, idx + 1, bound, baseStep);
      } else if (child.rules !== null) {
        const value = mergedDocument(child, childBase, env.ctx);
        if (value !== undefined) yield* walkWithStep(value, ref.path, idx + 1, bound, valueStep);
      } else {
        yield* walkMerged(ref, idx + 1, child, childBase, [...keys, key], bound);
      }
    }
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    const child = node.children.get(writtenKey(key));
    const childBase = base === undefined ? undefined : baseStep(base, key);
    if (child === undefined) {
      yield* walkWithStep(childBase, ref.path, idx + 1, e, baseStep);
    } else if (child.rules !== null) {
      yield* throughRule(ref, [...keys, key], idx + 1, e);
    } else {
      yield* walkMerged(ref, idx + 1, child, childBase, [...keys, key], e);
    }
  }
}

// Whether `ref` needs this leaf: it runs through a node above rules and there ends, iterates, or reads a segment
// that is not ground. A ref whose ground segments reach a rule set or a purely base subtree, or that ends above
// rules with no base value under it, is the core's own walk already. The scan reads only ground segments (a scalar,
// or a variable already bound); anything else is this leaf's to read.
function needsMerge(ref, env) {
  let node = env.ctx.program.tree;
  let base = env.ctx.data;
  for (const seg of ref.path) {
    if (seg.kind === 'Var' && !env.isBound(seg.name)) return true;
    if (seg.kind !== 'Scalar' && seg.kind !== 'Var') return true;
    const key = seg.kind === 'Scalar' ? seg.value : env.lookup(seg.name);
    const child = node.children.get(writtenKey(key));
    if (child === undefined || child.rules !== null) return false;
    base = base === undefined ? undefined : baseStep(base, key);
    node = child;
  }
  return base !== undefined;
}

intercept('node', 'Ref', (ref, env, next) => {
  if (delegated.has(ref) || ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) {
    return next();
  }
  if (env.ctx.overrides?.withData !== undefined) return next();
  if (env.ctx.program.tree.children.size === 0 || !needsMerge(ref, env)) return next();
  return walkMerged(ref, 0, env.ctx.program.tree, env.ctx.data, [], env);
});
