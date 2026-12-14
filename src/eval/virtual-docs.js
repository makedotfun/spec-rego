// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs over
// the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// A package node of the rule tree is a document in its own right: its extent, the object of every child's document.
// A child that is a rule contributes its value (a complete rule's, a partial set's, a partial object's), a child
// that is a package its own extent, a function nothing (a function is not a document, so it stands in no extent and
// a ref naming it, ground or by a variable's value, is undefined), and a rule that is undefined nothing either: the
// key is absent, never a null. Children are read in the order of their keys, OPA's order, so of several errors in
// one extent the first is the one at the smallest key. Base data under a package merges into its extent key by key,
// recursively where both sides hold an object; base data at a rule's own path is the compiler's conflict, checked
// before evaluation, so a rule's document never merges.
//
// A ref into `data` walks the tree segment by segment. A ground segment (or one whose term gives values, a bound
// variable, a ref, a call: dynamic dispatch) goes to the child it names, or into the base document where no child
// stands, without reading the rest of the package: a conflict in a sibling rule is no error of a ground read. An
// unbound variable segment reads the whole document at that point (the extent, merged over the base) and ranges
// over its keys, so a conflict anywhere in the extent is that read's error, as OPA's. At a partial object a ground
// segment asks for that key alone, beside the child document of the same key: a child that is a package or a partial
// object conflicts with a value the object gives that key whatever the values, a child that is one complete or
// set rule only when its value differs.

import { writtenKey } from '../compiler/modules.js';
import { CODES, regoError } from '../core/errors.js';
import { Env } from '../core/env.js';
import { evalBody, evaluate, intercept } from '../core/eval.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { compare, equal, isObject, isSet, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';

const sortedChildren = new WeakMap();

function childrenOf(node) {
  let children = sortedChildren.get(node);
  if (children === undefined) {
    children = [...node.children.values()].sort((a, b) => compare(a.key, b.key));
    sortedChildren.set(node, children);
  }
  return children;
}

const uniqueError = () => regoError(CODES.evalConflict, 'object keys must be unique');

// Whether the child document at a partial object's key conflicts with a value the object gives that key: a child
// that is a package or a partial object conflicts unless its document is empty (then it is absent, below), and a
// conflict inside it is reported as this one; a child that is one complete or set rule conflicts only on a
// differing value, and an absent one not at all.
function childConflicts(child, hit, ctx) {
  const partial = child.rules === null || child.rules.kind === 'object';
  let value;
  try {
    value = childDocument(child, ctx);
  } catch (err) {
    if (partial && err?.code === CODES.evalConflict) throw uniqueError();
    throw err;
  }
  if (value === undefined) return false;
  return partial ? true : !equal(hit, value);
}

// The document a child of a partial object contributes beside it, or undefined: a package, partial set or
// partial object child whose document is empty contributes nothing (it is absent from the object, and a ref
// naming it is undefined), where a complete child's empty value stands.
function childDocument(child, ctx) {
  const value = documentOf(child, undefined, ctx);
  const partial = child.rules === null || child.rules.kind === 'set' || child.rules.kind === 'object';
  if (partial && ((isObject(value) && value.size === 0) || (isSet(value) && value.size === 0))) return undefined;
  return value;
}

// The whole value of a partial object: its rules' pairs (each key asked for through the object leaf's lookup, so
// a key given two values is its conflict) beside its child documents. A child whose key the object also gives
// conflicts as childConflicts says; an empty package or object child beside such a key stands aside, where the
// object leaf's own whole value would insert the empty object over it.
function objectValue(node, ctx) {
  const rs = node.rules;
  const pairs = [];
  const seen = new Map();
  const insert = (key, value) => {
    const id = keyOf(key);
    if (seen.has(id)) {
      if (!equal(seen.get(id), value)) throw uniqueError();
    } else {
      seen.set(id, value);
      pairs.push([key, value]);
    }
  };
  for (const rule of rs.rules) {
    for (const env of evalBody(rule.body, Env.of(ctx))) {
      const keys = [];
      try {
        for (const [key] of evaluate(rule.key, env)) keys.push(key);
      } catch (err) {
        if (err?.code !== CODES.evalType && err?.code !== CODES.evalBuiltin) throw err;
        ctx.builtinErrors.push(err);
        if (ctx.strict) throw err;
      }
      for (const key of keys) {
        const value = ruleOf('object').lookup(rs, key, ctx);
        if (value !== undefined) insert(key, value);
      }
    }
  }
  for (const child of childrenOf(node)) {
    const hit = seen.get(keyOf(child.key));
    if (hit !== undefined) {
      if (childConflicts(child, hit, ctx)) throw uniqueError();
    } else {
      const value = childDocument(child, ctx);
      if (value !== undefined) insert(child.key, value);
    }
  }
  return objectOf(pairs);
}

// The value of the rule set at `node`, or undefined: a function's is no document. The context's cache holds it
// once computed (the complete and set leaves compute through the cache), so this asks the cache first and the
// kind's evaluator only on a miss; a partial object's whole value is objectValue's, cached here.
function ruleValue(node, ctx) {
  const rs = node.rules;
  if (rs.kind === 'function') return undefined;
  if (rs.kind === 'object') {
    const cached = ctx.cache.get(rs);
    if (cached !== undefined) return cached;
    const value = objectValue(node, ctx);
    ctx.cache.set(rs, value);
    return value;
  }
  if (ctx.cache.has(rs)) return ctx.cache.get(rs);
  const entry = ruleOf(rs.kind);
  const value = typeof entry === 'object' && entry !== null ? entry.value(rs, ctx) : entry(rs, ctx);
  ctx.cache.set(rs, value);
  return ctx.cache.get(rs);
}

// The document of a package node: its extent merged over the base document `base` under it. Each child reads
// against the base value at its own key, so the merge recurses where a sub-package and the base both hold an
// object; base keys no child gives stand as they are. A base that is no object stands only where the extent is
// empty (the compiler refuses it over any rule below, so what is left is a package of functions alone).
function extentOf(node, base, ctx) {
  const pairs = [];
  const given = new Set();
  for (const child of childrenOf(node)) {
    const childBase = base !== undefined ? baseStep(base, child.key) : undefined;
    const value = documentOf(child, childBase, ctx);
    if (value !== undefined) {
      pairs.push([child.key, value]);
      given.add(keyOf(child.key));
    }
  }
  if (isObject(base)) {
    for (const [key, value] of base.entries()) if (!given.has(keyOf(key))) pairs.push([key, value]);
  } else if (base !== undefined && pairs.length === 0) {
    return base;
  }
  return objectOf(pairs);
}

/** The document a rule-tree node contributes over the base value `base` under it, or undefined. */
function documentOf(node, base, ctx) {
  return node.rules !== null ? ruleValue(node, ctx) : extentOf(node, base, ctx);
}

// A ground segment at a partial object: the object's value at `key` beside the child document of that key.
function* walkObjectKey(node, base, path, idx, key, env) {
  const hit = ruleOf('object').lookup(node.rules, key, env.ctx);
  const child = node.children.get(writtenKey(key));
  const baseChild = base !== undefined ? baseStep(base, key) : undefined;
  if (hit === undefined) {
    if (child !== undefined && idx + 1 === path.length) {
      const value = childDocument(child, env.ctx);
      if (value !== undefined) yield [value, env];
      return;
    }
    yield* walkData(child, baseChild, path, idx + 1, env);
    return;
  }
  if (child !== undefined && childConflicts(child, hit, env.ctx)) throw uniqueError();
  yield* walkWithStep(hit, path, idx + 1, env, valueStep);
}

// The [value, env] pairs of the ref segments `path` from `idx` on, at the tree node `node` over the base value
// `base`: a package's ground segment descends to its child (or the base), its variable segment ranges over the
// merged extent; a rule node's value is walked into as any value, a partial object's ground key asked for alone.
function* walkData(node, base, path, idx, env) {
  if (node === undefined) {
    yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (idx === path.length) {
    const value = documentOf(node, base, env.ctx);
    if (value !== undefined) yield [value, env];
    return;
  }
  const seg = path[idx];
  const unbound = seg.kind === 'Var' && !env.isBound(seg.name);
  if (node.rules !== null) {
    if (node.rules.kind === 'function') return;
    if (node.rules.kind === 'object' && !unbound) {
      for (const [key, e] of evaluate(seg, env)) yield* walkObjectKey(node, base, path, idx, key, e);
      return;
    }
    const value = ruleValue(node, env.ctx);
    if (value !== undefined) yield* walkWithStep(value, path, idx, env, valueStep);
    return;
  }
  if (unbound) {
    yield* walkWithStep(extentOf(node, base, env.ctx), path, idx, env, valueStep);
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    const child = node.children.get(writtenKey(key));
    const baseChild = base !== undefined ? baseStep(base, key) : undefined;
    yield* walkData(child, baseChild, path, idx + 1, e);
  }
}

defineHook('extent', (node, ctx) => documentOf(node, undefined, ctx));

// Refs into `data` are this leaf's walk; every other ref is the evaluation core's, as before.
intercept('node', 'Ref', (ref, env, next) => {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  return walkData(env.ctx.program.tree, env.ctx.data, ref.path, 0, env);
});
