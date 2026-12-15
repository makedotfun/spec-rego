// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object),
// variables in refs over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// The document of a rule-tree node that holds no rules is its extent: an object of every
// child's document, nested packages included, undefined rules and functions left out, read
// in key order as OPA reads a package, so the first of several errors is OPA's. The core
// answers a ref that stops at such a node, or whose next segment is ground, from its own
// extent. What it does not answer is a variable segment over a node whose children are
// themselves packages or intermediate rule heads (`data.a[x]` over `package a.b.c`,
// `data.test.p[x]` over `p.q.r := 1`, `data[x]`): there the ref is intercepted here and
// walked down the tree, binding the variable to each child key in turn and evaluating only
// the branch the rest of the ref reads, as OPA's dynamic dispatch does. Base data standing
// under the same path is walked beside the tree, the two documents merged key by key, so a
// variable binds base keys and virtual keys alike.

import { evaluate, intercept } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { childOf, sortTree } from '../core/rule-tree.js';
import { compare, isArray, isObject, isSet, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep } from './eval/lookup.js';
import { extentOf } from './eval/rules.js';

// A package's documents are read in key order: the tree is put in that order once per program.
const sortedPrograms = new WeakSet();
function ensureSorted(ctx) {
  if (!sortedPrograms.has(ctx.program)) {
    sortedPrograms.add(ctx.program);
    sortTree(ctx.program.tree);
  }
}

defineHook('extent', (node, ctx) => {
  ensureSorted(ctx);
  return extentOf(node, ctx);
});

// The document of one node: its rule set's value through the kind's registered evaluator,
// or the extent of its children. Undefined for a function and for an undefined rule.
function documentOf(node, ctx) {
  if (node.rules === null) {
    const pairs = [];
    const children = [...node.children.values()].sort((a, b) => compare(a.key, b.key));
    for (const child of children) {
      const value = documentOf(child, ctx);
      if (value !== undefined) pairs.push([child.key, value]);
    }
    return objectOf(pairs);
  }
  if (node.rules.kind === 'function') return undefined;
  if (ctx.cache.has(node.rules)) return ctx.cache.get(node.rules);
  const entry = ruleOf(node.rules.kind);
  return entry !== null && typeof entry === 'object' && typeof entry.value === 'function'
    ? entry.value(node.rules, ctx)
    : undefined;
}

// The base document `base` with the virtual document `ext` over it: objects merge key by
// key, and at any other pair the virtual document stands.
function mergeDocs(base, ext) {
  if (!isObject(base) || !isObject(ext)) return ext === undefined ? base : ext;
  const pairs = [];
  for (const [key, value] of base.entries()) {
    pairs.push([key, ext.has(key) ? mergeDocs(value, ext.get(key)) : value]);
  }
  for (const [key, value] of ext.entries()) {
    if (!base.has(key)) pairs.push([key, value]);
  }
  return objectOf(pairs);
}

// The document at a node with base data beside it, or undefined.
function mergedDocument(node, base, ctx) {
  if (node === undefined) return base;
  return mergeDocs(base, documentOf(node, ctx));
}

function* entries(val) {
  if (isArray(val)) {
    for (let i = 0; i < val.length; i += 1) yield [num(i), val[i]];
  } else if (isObject(val)) {
    yield* val.entries();
  } else if (isSet(val)) {
    for (const item of val.values()) yield [item, item];
  }
}

// The [value, env] pairs of `path` read into the plain value `val`.
function* walkValue(val, path, env) {
  if (val === undefined) return;
  if (path.length === 0) {
    yield [val, env];
    return;
  }
  const [seg, ...rest] = path;
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    for (const [key, next] of entries(val)) {
      yield* walkValue(next, rest, env.bind(seg.name, key));
    }
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    yield* walkValue(valueStep(val, key), rest, e);
  }
}

// The base value under the exact key `key` of `base`, as a variable binding it reads it:
// a number key and its spelling as a string are two keys, as in the merged document.
function baseChild(base, key) {
  if (isObject(base)) return base.get(key);
  if (isArray(base)) return baseStep(base, key);
  return undefined;
}

// The [value, env] pairs of `path` read from the tree `node` with base data `base` beside
// it. Either may be undefined, but not both along a branch that yields.
function* walk(node, base, path, env) {
  if (path.length === 0) {
    const doc = mergedDocument(node, base, env.ctx);
    if (doc !== undefined) yield [doc, env];
    return;
  }
  const [seg, ...rest] = path;
  const unbound = seg.kind === 'Var' && !env.isBound(seg.name);
  if (node !== undefined && node.rules !== null) {
    const lookup = node.rules.kind === 'object' ? ruleOf('object')?.lookup : undefined;
    if (typeof lookup === 'function' && !unbound) {
      // One ground key of a partial object: only that key is evaluated, so a conflict on
      // another key raises nothing, and a child or base value under the key merges over it.
      for (const [key, e] of evaluate(seg, env)) {
        const hit = lookup(node.rules, key, e.ctx);
        const child = childOf(node, key);
        const below = base === undefined ? undefined : baseStep(base, key);
        if (hit === undefined) yield* walk(child, below, rest, e);
        else if (child === undefined && below === undefined) yield* walkValue(hit, rest, e);
        else yield* walkValue(mergeDocs(mergeDocs(below, hit), child === undefined ? undefined : documentOf(child, e.ctx)), rest, e);
      }
      return;
    }
    yield* walkValue(mergedDocument(node, base, env.ctx), path, env);
    return;
  }
  if (unbound) {
    const keys = new Map();
    for (const [key] of entries(base)) keys.set(keyOf(key), key);
    if (node !== undefined) {
      for (const child of node.children.values()) keys.set(keyOf(child.key), child.key);
    }
    const ordered = [...keys.values()].sort(compare);
    for (const key of ordered) {
      yield* walk(childOf(node, key), baseChild(base, key), rest, env.bind(seg.name, key));
    }
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    const below = base === undefined ? undefined : baseStep(base, key);
    yield* walk(childOf(node, key), below, rest, e);
  }
}

intercept('node', 'Ref', (ref, env, next) => {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  ensureSorted(env.ctx);
  return walk(env.ctx.program.tree, env.ctx.data, ref.path, env);
});
