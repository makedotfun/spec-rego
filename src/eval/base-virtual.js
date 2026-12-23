// L020-base-virtual: Virtual over base documents: base data and rules under one path, merged
// (DESIGN.md "Rules and documents").
//
// The merged document at a rule-tree node is the base document there with the node's virtual
// document (L019-virtual-docs' extent) laid over it: where both are objects they combine key by
// key, recursively, so base siblings survive at every depth; an empty virtual document (an empty
// package, only undefined rules, only functions) leaves the base standing, and any other virtual
// document stands where the base is not an object. A rule whose own path holds a base value is
// already the compile-time conflicting-rule error, so the two sides of a merge never both claim
// one leaf: they meet only at packages, and at partial-object and ref-head nodes whose keys the
// base document shares.
//
// A ref that stops at such a node reads the merged document whole. A ref whose next segment is an
// unbound variable over such a node enumerates the keys of both sides once each -- a key in the
// base document and in the virtual document is yielded once, with the merged value under it --
// and walks on from each key as the ground ref for that key does, so deeper merges, base array
// indices and rule values all answer as they do ground. Every other ref is left to the leaves
// and the core below: a ground segment into a rule, a variable over a rule's own value, and a
// package holding no base content (L019's dispatch) are already walked rightly there.

import { writtenKey } from '../compiler/modules.js';
import { evaluate, intercept } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineHook, hookOf, ruleOf } from '../core/registry.js';
import { compare, isArray, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, walkWithStep } from './eval/lookup.js';
import { extentOf, ruleSetValue } from './eval/rules.js';

// The virtual document of `node`: L019's extent once it has landed. Before that, the core's
// reduced extent for a package, and a rule node's own value (a function has none).
function virtualOf(node, ctx) {
  const extent = hookOf('extent');
  if (extent !== undefined && extent.name !== 'stub') return extent(node, ctx);
  if (node.rules === null) return extentOf(node, ctx);
  if (node.rules.kind === 'function') return undefined;
  if (ctx.cache.has(node.rules)) return ctx.cache.get(node.rules);
  const kind = node.rules.kinds?.has('ref') ? 'ref' : node.rules.kind;
  if (kind !== 'object' && kind !== 'ref') return ruleSetValue(node.rules, ctx);
  const value = ruleOf(kind).value(node.rules, ctx);
  ctx.cache.set(node.rules, value);
  return value;
}

// `ext` laid over `base`: objects combine recursively, an empty virtual object leaves the base
// standing, and otherwise the virtual document stands.
function overlay(base, ext) {
  if (ext === undefined) return base;
  if (base === undefined) return ext;
  if (isObject(ext) && ext.size === 0) return base;
  if (!isObject(base) || !isObject(ext)) return ext;
  const pairs = [...base.entries()];
  for (const [key, value] of ext.entries()) {
    const under = base.get(key);
    pairs.push([key, under === undefined ? value : overlay(under, value)]);
  }
  return objectOf(pairs);
}

/** The document of `node` with the base document `base` merged under it. */
export function merge(base, node, ctx) {
  return overlay(base, virtualOf(node, ctx));
}

defineHook('merge', merge);

// Whether the base document at a node holds content a merge must keep: anything but nothing and
// the empty object, which the core's and L019's walks already answer rightly.
const baseContent = (base) => base !== undefined && !(isObject(base) && base.size === 0);

// Whether stopping or enumerating at `node` over `base` is this leaf's merged document: a
// package, a partial-object or ref-head node sharing its keys with the base, or a function node
// whose path the base document holds (the function itself contributes no document).
function mergedNode(node, base) {
  if (node === undefined || !baseContent(base)) return false;
  if (node.rules === null) return true;
  const kind = node.rules.kinds?.has('ref') ? 'ref' : node.rules.kind;
  return kind === 'object' || kind === 'ref' || kind === 'function';
}

// The branches `ref`'s prefix before its first unbound variable segment (or its end) leads to:
// each the rule-tree node, base document and ground keys the prefix names, under the env its
// segments bound. A scalar or bound segment names one branch; a computed segment one per value.
function* prefixBranches(ref, env, node, base, idx, stop, keys) {
  if (idx === stop) {
    yield { node, base, keys, env };
    return;
  }
  const segment = ref.path[idx];
  const known = segment.kind === 'Scalar' ? [[segment.value, env]]
    : segment.kind === 'Var' && env.isBound(segment.name) ? [[env.lookup(segment.name), env]]
      : evaluate(segment, env);
  for (const [key, bound] of known) {
    const child = node === undefined ? undefined : node.children.get(writtenKey(key));
    const baseChild = base === undefined ? undefined : baseStep(base, key);
    yield* prefixBranches(ref, bound, child, baseChild, idx + 1, stop, [...keys, key]);
  }
}

// The keys an enumeration over `base` and the virtual document `ext` yields: both sides' keys,
// each once, in compare() order. A base array's keys are its indices; a base scalar has none.
function mergedKeys(base, ext) {
  const seen = new Set();
  const keys = [];
  const add = (key) => {
    const id = keyOf(key);
    if (!seen.has(id)) {
      seen.add(id);
      keys.push(key);
    }
  };
  if (isObject(base)) for (const [key] of base.entries()) add(key);
  if (isArray(base)) for (let i = 0; i < base.length; i += 1) add(num(i));
  if (isObject(ext)) for (const [key] of ext.entries()) add(key);
  return keys.sort(compare);
}

const scalar = (value) => ({ kind: 'Scalar', value, text: '' });

// One merged branch: at the ref's end the merged document whole; at an unbound variable, each
// merged key in turn, walked on as the ground ref for that key. A function child the base
// document holds answers with the base value, as a function has no document of its own.
function* walkMerged(ref, branch, stop) {
  const { node, base, keys, env } = branch;
  if (stop === ref.path.length) {
    const doc = merge(base, node, env.ctx);
    if (doc !== undefined) yield [doc, env];
    return;
  }
  const name = ref.path[stop].name;
  const ext = virtualOf(node, env.ctx);
  for (const key of mergedKeys(base, ext)) {
    const bound = env.bind(name, key);
    const child = node.children.get(writtenKey(key));
    const baseChild = baseStep(base, key);
    if ((node.rules?.kind === 'function' || child?.rules?.kind === 'function')
      && baseChild !== undefined) {
      yield* walkWithStep(baseChild, ref.path, stop + 1, bound, baseStep);
    } else {
      const ground = { ...ref, path: [...keys.map(scalar), scalar(key), ...ref.path.slice(stop + 1)] };
      yield* evaluate(ground, bound);
    }
  }
}

intercept('node', 'Ref', function* mergedRef(ref, env, next) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')
    || !baseContent(env.ctx.data)) {
    yield* next();
    return;
  }
  const stopAt = ref.path.findIndex((segment) => segment.kind === 'Var' && !env.isBound(segment.name));
  const stop = stopAt < 0 ? ref.path.length : stopAt;
  // The branches are collected before any is walked, so a ref that is not this leaf's is handed
  // on whole, its prefix segments evaluated there as usual.
  const branches = [...prefixBranches(ref, env, env.ctx.program.tree, env.ctx.data, 0, stop, [])];
  if (!branches.some((branch) => mergedNode(branch.node, branch.base))) {
    yield* next();
    return;
  }
  for (const branch of branches) {
    if (mergedNode(branch.node, branch.base)) {
      yield* walkMerged(ref, branch, stop);
    } else {
      // A branch with no merged document (a computed prefix naming a plain package, say) is
      // walked as the ground ref its prefix names, which the leaves below answer.
      const ground = { ...ref, path: [...branch.keys.map(scalar), ...ref.path.slice(stop)] };
      yield* evaluate(ground, branch.env);
    }
  }
});
