// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs
// over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// The extent of a node is an object of every child's document: a function contributes nothing, an undefined
// complete rule is absent, an empty partial set or object is present as [] or {}, a child holding no rules
// contributes its own extent ({} for an empty package). The base document is not part of an extent; merging
// it under the virtual document is L020's hook.
//
// An unbound segment over a virtual node ranges over that node's keys, nested packages included
// (data.a[x].p binds x to each child package of a). The core's reduced walk only iterates the base document
// there, so this leaf intercepts data refs with an unbound segment at or below a rule-tree node and walks
// the tree itself -- lazily and selectively, as OPA's topdown evaluation does: only the documents the path
// touches are evaluated. Materialising the whole extent first would evaluate every sibling rule, so a
// conflicting or (strict) failing rule beside the dispatch target would raise where OPA answers from the
// target alone, and a consumer stopping at the first row would pay for every later child. A ground key
// through a partial object is read with L010's lookup, insulated from other keys' conflicts; a path through
// a ref-head set is rewritten with its concrete prefix and handed back to the intercept chain, so L018's
// ground-prefix filtering applies even when a prefix segment was computed (data.test[input.k].q[x]).
//
// The base document merges only at the node where the unbound segment sits, as the seed's mergeDocs merges
// it there (deeper merging is L020's): base keys range alongside virtual children, a defined virtual child
// shadows the base value at its key, and a base-only branch keeps store-path lookup for the rest of the ref.
// Documents materialise through the landed rule evaluators, never the seed's reduced ones (whose partial
// object keeps the first value of a key and drops child documents): the demand L010/L018 put on the context
// cache when their ref handling runs is put on first here.

import { evaluate, intercept, match } from '../core/eval.js';
import { bareNames } from '../core/iteration.js';
import { childOf } from '../core/rule-tree.js';
import { entriesOf } from '../core/rule-values.js';
import { compare, isObject } from '../core/value.js';
import { baseStep, valueStep } from './eval/lookup.js';
import { mergeDocs } from './eval/rules.js';
import {
  ensureDocumentCache, extent, isRefSet, objectHit, wholeValue,
} from './virtual-docs/documents.js';

const DELEGATE = Object.freeze({});
const delegated = new WeakSet();

const isUnboundSeg = (seg, env) => (seg.kind === 'Var' && !env.isBound(seg.name))
  || bareNames([seg]).some((name) => !env.isBound(name));

// Hand the ref back to the intercept chain with its concrete prefix written as constants: a ref-head set then
// gets L018's ground-prefix filtering, and a base-only or empty-package path gets the core's walk, without
// re-evaluating the segments that produced the prefix (their bindings ride along in `env`).
function delegate(ref, keys, index, env) {
  const rewritten = {
    ...ref,
    path: [...keys.map((key) => ({ kind: 'Scalar', value: key, text: '' })), ...ref.path.slice(index)],
  };
  delegated.add(rewritten);
  return evaluate(rewritten, env);
}

// The state a child node contributes when the walk descends to it beside the base value `baseChild` at the
// same key: an undefined document (a function, an undefined complete rule) leaves the base value standing, a
// defined one shadows it. Null when neither stands. A partial object, set or ref-head child is defined
// without evaluating its whole value, so a ground segment below it stays insulated from its other keys.
function childState(child, baseChild, ctx) {
  if (child === undefined) return baseChild === undefined ? null : { value: baseChild, base: true };
  if (child.rules === null) return { node: child, base: undefined, merge: false };
  if (child.rules.kind === 'function') {
    return baseChild === undefined ? null : { value: baseChild, base: true };
  }
  if (child.rules.kind === 'complete') {
    const value = wholeValue(child.rules, ctx);
    if (value !== undefined) return { value, base: false };
    return baseChild === undefined ? null : { value: baseChild, base: true };
  }
  return { node: child, base: undefined, merge: false };
}

function stepValue(value, keys, from, step) {
  let cur = value;
  for (let i = from; i < keys.length && cur !== undefined; i += 1) cur = step(cur, keys[i]);
  return cur;
}

// The walk state at the concrete prefix `keys`, or DELEGATE when the core or L018 answers the ref better
// (no node there, an empty package, or a ref-head set on the way). The base document is tracked alongside
// the tree so it can merge at the node where the unbound segment sits.
function initialState(keys, env) {
  const { ctx } = env;
  let node = ctx.program.tree;
  let base = ctx.data;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (node === undefined) {
      base = base !== undefined ? baseStep(base, key) : undefined;
      continue;
    }
    if (node.rules !== null) {
      if (isRefSet(node.rules)) return DELEGATE;
      if (node.rules.kind === 'object') {
        const hit = objectHit(node, key, ctx);
        if (hit !== undefined) return { value: stepValue(hit, keys, i + 1, valueStep), base: false };
        node = childOf(node, key);
      } else {
        const value = wholeValue(node.rules, ctx);
        return { value: stepValue(value, keys, i + 1, valueStep), base: false };
      }
    } else {
      node = childOf(node, key);
    }
    base = base !== undefined ? baseStep(base, key) : undefined;
  }
  if (node === undefined || (node.rules === null && node.children.size === 0 && keys.length > 0)) return DELEGATE;
  if (node.rules !== null) return { node, base: undefined, merge: false };
  return { node, base, merge: true };
}

// The document a state stands for when the ref ends there.
function documentValue(state, ctx) {
  if ('value' in state) return state.value;
  if (state.node.rules !== null) return wholeValue(state.node.rules, ctx);
  return state.merge && state.base !== undefined ? mergeDocs(state.base, state.node, ctx) : extent(state.node, ctx);
}

// The [key, child, baseValue] triples an unbound segment ranges over at a package node: virtual children and
// (where the base document merges here) base object keys, in OPA's key order, a shared key once.
function* branchKeys(state) {
  const children = [...state.node.children.values()].sort((a, b) => compare(a.key, b.key));
  const baseEntries = state.merge && isObject(state.base) ? state.base.entries() : [];
  let i = 0;
  let j = 0;
  while (i < children.length || j < baseEntries.length) {
    const child = children[i];
    const baseEntry = baseEntries[j];
    const order = child === undefined ? 1 : baseEntry === undefined ? -1 : compare(child.key, baseEntry[0]);
    if (order < 0) {
      yield [child.key, child, undefined];
      i += 1;
    } else if (order > 0) {
      yield [baseEntry[0], undefined, baseEntry[1]];
      j += 1;
    } else {
      yield [child.key, child, baseEntry[1]];
      i += 1;
      j += 1;
    }
  }
}

function* walkValueEntries(state, ref, index, keys, env) {
  const seg = ref.path[index];
  for (const [key, value] of entriesOf(state.value)) {
    for (const bound of match(seg, key, env)) {
      yield* walk({ value, base: state.base }, ref, index + 1, [...keys, key], bound);
    }
  }
}

function* walkUnbound(state, ref, index, keys, env) {
  const seg = ref.path[index];
  if ('value' in state) return yield* walkValueEntries(state, ref, index, keys, env);
  if (state.node.rules !== null) {
    if (isRefSet(state.node.rules)) return yield* delegate(ref, keys, index, env);
    const value = wholeValue(state.node.rules, env.ctx);
    return yield* walkValueEntries({ value, base: false }, ref, index, keys, env);
  }
  if (state.merge && state.base !== undefined && !isObject(state.base)) {
    // A non-object base document at a package node: the seed's merge decides whole (extent, or the base
    // itself when the extent is empty), so materialise that one document.
    const doc = mergeDocs(state.base, state.node, env.ctx);
    return yield* walkValueEntries({ value: doc, base: doc === state.base }, ref, index, keys, env);
  }
  for (const [key, child, baseChild] of branchKeys(state)) {
    for (const bound of match(seg, key, env)) {
      const next = childState(child, baseChild, env.ctx);
      if (next !== null) yield* walk(next, ref, index + 1, [...keys, key], bound);
    }
  }
}


function* descend(state, key, ref, index, keys, env) {
  const nextKeys = [...keys, key];
  if ('value' in state) {
    const value = state.value === undefined
      ? undefined
      : (state.base ? baseStep : valueStep)(state.value, key);
    if (value !== undefined) yield* walk({ value, base: state.base }, ref, index + 1, nextKeys, env);
    return;
  }
  const { node } = state;
  if (node.rules !== null) {
    if (isRefSet(node.rules)) return yield* delegate(ref, nextKeys, index + 1, env);
    if (node.rules.kind === 'object') {
      const hit = objectHit(node, key, env.ctx);
      if (hit !== undefined) return yield* walk({ value: hit, base: false }, ref, index + 1, nextKeys, env);
      const next = childState(childOf(node, key), undefined, env.ctx);
      if (next !== null) yield* walk(next, ref, index + 1, nextKeys, env);
      return;
    }
    const whole = wholeValue(node.rules, env.ctx);
    const value = whole === undefined ? undefined : valueStep(whole, key);
    if (value !== undefined) yield* walk({ value, base: false }, ref, index + 1, nextKeys, env);
    return;
  }
  if (state.merge && state.base !== undefined && !isObject(state.base)) {
    const doc = mergeDocs(state.base, node, env.ctx);
    const value = (doc === state.base ? baseStep : valueStep)(doc, key);
    if (value !== undefined) {
      yield* walk({ value, base: doc === state.base }, ref, index + 1, nextKeys, env);
    }
    return;
  }
  const baseChild = state.merge && state.base !== undefined ? baseStep(state.base, key) : undefined;
  const next = childState(childOf(node, key), baseChild, env.ctx);
  if (next !== null) yield* walk(next, ref, index + 1, nextKeys, env);
}

function* walk(state, ref, index, keys, env) {
  if (index === ref.path.length) {
    const value = documentValue(state, env.ctx);
    if (value !== undefined) yield [value, env];
    return;
  }
  const seg = ref.path[index];
  if (isUnboundSeg(seg, env)) return yield* walkUnbound(state, ref, index, keys, env);
  for (const [key, bound] of evaluate(seg, env)) {
    yield* descend(state, key, ref, index, keys, bound);
  }
}

// The concrete prefixes before the first unbound segment: a segment before it may take several values
// (data.a[data.b[x]][y] binds x on the way), and each is a branch of the walk.
function* prefixes(path, env, index = 0, keys = []) {
  if (index === path.length || isUnboundSeg(path[index], env)) {
    yield { keys, index, env };
    return;
  }
  for (const [key, bound] of evaluate(path[index], env)) {
    yield* prefixes(path, bound, index + 1, [...keys, key]);
  }
}

function* evalVirtualRef(ref, env, next) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return yield* next();
  if (delegated.has(ref)) return yield* next();
  if (!ref.path.some((seg) => isUnboundSeg(seg, env))) return yield* next();
  ensureDocumentCache(env.ctx);
  for (const prefix of prefixes(ref.path, env)) {
    const state = initialState(prefix.keys, prefix.env);
    if (state === DELEGATE) yield* delegate(ref, prefix.keys, prefix.index, prefix.env);
    else yield* walk(state, ref, prefix.index, prefix.keys, prefix.env);
  }
}

intercept('node', 'Ref', evalVirtualRef);
