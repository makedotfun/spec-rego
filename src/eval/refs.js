// L005-eval, refs: the two lookups and the walk of a ref. A program value (input, a rule value, a local) is indexed
// as OPA's ast.Value Get: an array index is a number of integer value written with no exponent, never a string; a
// set's member is the key it was asked by. The base document under `data` is read as OPA's store reads a path: an
// array index may be a string of a decimal integer, a number finds the object key of its text, and a boolean, null
// or composite key finds nothing. A ref into `data` walks the rule tree and the base document together; a subtree
// with no rules has its extent built here, a subtree holding rules goes to the extent/merge hooks (other leaves').

import { evaluate } from '../core/eval.js';
import { InternalError } from '../core/errors.js';
import { num, toBigInt } from '../core/number.js';
import { hookOf, ruleOf } from '../core/registry.js';
import { EMPTY_OBJECT, isArray, isNumber, isObject, isSet, keyOf, objectOf } from '../core/value.js';
import { childKey } from '../compiler/modules.js';

/** The index of `value` (an array) under the number `key` (Value.Get), or undefined. */
function arrayIndex(value, key) {
  if (!isNumber(key)) return undefined;
  if (/[eE]/.test(key.text)) return undefined;
  const bi = toBigInt(key);
  if (bi === null || bi < 0n || bi >= BigInt(value.length)) return undefined;
  return Number(bi);
}

/** OPA's ast.Value Get of `key` in `value`, or undefined. */
export function valueGet(value, key) {
  if (isArray(value)) {
    const idx = arrayIndex(value, key);
    return idx === undefined ? undefined : value[idx];
  }
  if (isObject(value)) return value.get(key);
  if (isSet(value)) return value.has(key) ? key : undefined;
  return undefined;
}

/** The index of `value` (an array) under `key` as the store reads it, or undefined. */
function storeArrayIndex(value, key) {
  if (isNumber(key)) return arrayIndex(value, key);
  if (typeof key === 'string') {
    const m = /^\+?([0-9]+)(?:\.([0-9]+))?$/.exec(key);
    if (m === null) return undefined;
    if (m[2] !== undefined && !/^0+$/.test(m[2])) return undefined;
    const n = BigInt(m[1]);
    if (n >= BigInt(value.length)) return undefined;
    return Number(n);
  }
  return undefined;
}

/** The store's read of `key` in the object `value`, or undefined (booleans, null and composites find nothing). */
function storeObjectGet(value, key) {
  if (isNumber(key)) return value.get(key.text);
  if (typeof key === 'string') return value.get(key);
  return undefined;
}

/** The store's read of `key` in the base-document value `value`, or undefined. */
export function storeGet(value, key) {
  if (isArray(value)) {
    const idx = storeArrayIndex(value, key);
    return idx === undefined ? undefined : value[idx];
  }
  if (isObject(value)) return storeObjectGet(value, key);
  return undefined;
}

/** The base-document value at the ground path `path` (an array of key values), or undefined. */
export function storeLookup(value, path) {
  let cur = value;
  for (const seg of path) {
    if (cur === undefined) return undefined;
    cur = storeGet(cur, seg);
  }
  return cur;
}

/** The keys an unbound variable iterates over in `value`: compare order for objects and sets, indices for arrays. */
export function keysOf(value) {
  if (isObject(value)) return value.keys();
  if (isSet(value)) return value.values();
  if (isArray(value)) return value.map((_, i) => num(i));
  return [];
}

/** Whether `node` or any node under it holds a rule set. */
export function subtreeHasRules(node) {
  if (node.rules !== null) return true;
  for (const child of node.children.values()) if (subtreeHasRules(child)) return true;
  return false;
}

/**
 * The extent of a tree node with no rules in its subtree: the base value at its path when it has no children (or
 * `{}` when there is none), else an object of its children's extents merged over the base value's entries. A
 * subtree holding rules goes to the extent hook (L019-virtual-docs), and a non-object base under children to merge.
 */
export function extentOf(node, ctx) {
  if (subtreeHasRules(node)) {
    const hook = hookOf('extent');
    if (hook === undefined) throw new InternalError('no extent hook');
    return hook(node, ctx);
  }
  const base = storeLookup(ctx.data, node.path);
  if (node.children.size === 0) return base === undefined ? EMPTY_OBJECT : base;
  if (base !== undefined && !isObject(base)) {
    const hook = hookOf('merge');
    if (hook === undefined) throw new InternalError('no merge hook');
    return hook(node, ctx, base);
  }
  const pairs = [];
  if (isObject(base)) for (const [k, v] of base.entries()) pairs.push([k, v]);
  for (const child of node.children.values()) {
    const key = child.key;
    const childExtent = extentOf(child, ctx);
    const at = pairs.findIndex(([k]) => keyOf(k) === keyOf(key));
    if (at >= 0) pairs[at] = [key, childExtent];
    else pairs.push([key, childExtent]);
  }
  return objectOf(pairs);
}

/**
 * walkValue(segments, value, env): the [value, env] pairs of walking the ref segments `segments` in the plain
 * value `value`. An unbound variable segment iterates the value's keys; any other segment is evaluated (it may
 * itself yield several keys) and indexed by Value.Get.
 */
export function* walkValue(segments, value, env) {
  if (segments.length === 0) {
    yield [value, env];
    return;
  }
  const [seg, ...rest] = segments;
  if (seg.kind === 'Var' && env.lookup(seg.name) === undefined) {
    for (const key of keysOf(value)) {
      const result = valueGet(value, key);
      if (result === undefined) continue;
      yield* walkValue(rest, result, env.bind(seg.name, key));
    }
    return;
  }
  for (const [key, e1] of evaluate(seg, env)) {
    const result = valueGet(value, key);
    if (result === undefined) continue;
    yield* walkValue(rest, result, e1);
  }
}

/**
 * walkStore(segments, value, env): as walkValue, but the value is a base-document value under `data`, so its
 * segments are read as the store reads them (an array index may be a string, a number finds the object key of its
 * text). An unbound variable segment iterates the value's keys, indexed by Value.Get once bound.
 */
export function* walkStore(segments, value, env) {
  if (segments.length === 0) {
    yield [value, env];
    return;
  }
  const [seg, ...rest] = segments;
  if (seg.kind === 'Var' && env.lookup(seg.name) === undefined) {
    for (const key of keysOf(value)) {
      const result = valueGet(value, key);
      if (result === undefined) continue;
      yield* walkStore(rest, result, env.bind(seg.name, key));
    }
    return;
  }
  for (const [key, e1] of evaluate(seg, env)) {
    const result = storeGet(value, key);
    if (result === undefined) continue;
    yield* walkStore(rest, result, e1);
  }
}

/** The [value, env] pairs of a `data` ref that ends here: a rule set's value, a node's extent, or the base value. */
function* walkDataEnd(env, node, basePath) {
  if (node !== undefined && node.rules !== null) {
    const ruleFn = ruleOf(node.rules.kind);
    if (ruleFn === undefined) throw new InternalError(`no rule evaluator for ${node.rules.kind}`);
    const v = ruleFn(node.rules, env.ctx);
    if (v !== undefined) yield [v, env];
    return;
  }
  if (node !== undefined) {
    yield [extentOf(node, env.ctx), env];
    return;
  }
  const base = storeLookup(env.ctx.data, basePath);
  if (base !== undefined) yield [base, env];
}

/** The [value, env] pairs of a `data` ref continuing past a node that holds rules: its value, walked by Value.Get. */
function* walkDataRules(rest, node, env) {
  const ruleFn = ruleOf(node.rules.kind);
  if (ruleFn === undefined) throw new InternalError(`no rule evaluator for ${node.rules.kind}`);
  const v = ruleFn(node.rules, env.ctx);
  if (v === undefined) return;
  yield* walkValue(rest, v, env);
}

/** The [value, env] pairs of a `data` ref whose next segment is an unbound variable: the node's (or base) extent. */
function* walkDataVar(rest, seg, env, node, basePath) {
  const extent = node !== undefined ? extentOf(node, env.ctx) : storeLookup(env.ctx.data, basePath);
  if (extent === undefined) return;
  for (const key of keysOf(extent)) {
    const result = valueGet(extent, key);
    if (result === undefined) continue;
    yield* walkValue(rest, result, env.bind(seg.name, key));
  }
}

/** The [value, env] pairs of a `data` ref whose next segment is ground: a child node, or the base document. */
function* walkDataGround(rest, seg, env, node, basePath) {
  for (const [key, e1] of evaluate(seg, env)) {
    if (node !== undefined) {
      const child = node.children.get(childKey(key));
      if (child !== undefined) {
        yield* walkData(rest, e1, child, [...basePath, key]);
        continue;
      }
    }
    // No child node: the ref continues in the base document, read as the store reads it.
    const base = storeLookup(env.ctx.data, basePath);
    const result = base === undefined ? undefined : storeGet(base, key);
    if (result === undefined) continue;
    yield* walkStore(rest, result, e1);
  }
}

/**
 * walkData(segments, env, node, basePath): the [value, env] pairs of walking the `data` ref segments `segments`
 * from the tree node `node` (or undefined when no node is at this path) and the base-document path `basePath`. A
 * node with rules gives the rule set's value and the rest walks in it; a ground segment descends to a child node
 * or reads the base document; an unbound variable iterates the node's extent.
 */
export function* walkData(segments, env, node, basePath) {
  if (segments.length === 0) {
    yield* walkDataEnd(env, node, basePath);
    return;
  }
  const [seg, ...rest] = segments;
  if (node !== undefined && node.rules !== null) {
    yield* walkDataRules(rest, node, env);
    return;
  }
  if (seg.kind === 'Var' && env.lookup(seg.name) === undefined) {
    yield* walkDataVar(rest, seg, env, node, basePath);
    return;
  }
  yield* walkDataGround(rest, seg, env, node, basePath);
}

/** evalDataRef(segments, env): the [value, env] pairs of the `data` ref with the segments `segments`. */
export function* evalDataRef(segments, env) {
  yield* walkData(segments, env, env.ctx.program.tree, []);
}

/** evalInputRef(segments, env): the [value, env] pairs of the `input` ref with the segments `segments`. */
export function* evalInputRef(segments, env) {
  if (env.ctx.input === undefined) return;
  yield* walkValue(segments, env.ctx.input, env);
}
