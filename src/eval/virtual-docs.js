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
// The base document is tracked alongside every node the walk descends to, and merges at each such node as
// the seed's mergeDocs merges it there (one level: a shared key's virtual document stands whole; deeper
// merging is L020's). Dropping it at a child package or a partial object would lose base keys the seed's
// walk already answers (data.a[x].z where only the base document holds z under a.b, or under a partial
// object a.p). Base keys range alongside virtual children, an undefined virtual document (a function, an
// undefined complete rule) leaves the base value standing, a defined non-object document shadows it, and a
// base-only branch keeps store-path lookup for the rest of the ref. A non-object base document at a package
// node never materialises the extent: the virtual children range, and only an empty package ranges over the
// base value itself. Documents materialise through the landed rule evaluators, never the seed's reduced
// ones (whose partial object keeps the first value of a key and drops child documents): the demand
// L010/L018 put on the context cache when their ref handling runs is put on first here.

import { evaluate, intercept, match } from '../core/eval.js';
import { bareNames } from '../core/iteration.js';
import { childOf } from '../core/rule-tree.js';
import { entriesOf } from '../core/rule-values.js';
import { compare, isObject } from '../core/value.js';
import { baseStep, valueStep } from './eval/lookup.js';
import {
  ensureDocumentCache, extent, isRefSet, mergeDocument, objectHit, wholeValue,
} from './virtual-docs/documents.js';

const DELEGATE = Object.freeze({});
const delegated = new WeakSet();

const isUnboundSeg = (seg, env) => (seg.kind === 'Var' && !env.isBound(seg.name))
  || bareNames([seg]).some((name) => !env.isBound(name));

// Hand the ref back to the intercept chain with its concrete prefix written as constants: a ref-head set then
// gets L018's ground-prefix filtering, without re-evaluating the segments that produced the prefix (their
// bindings ride along in `env`).
function delegate(ref, keys, index, env) {
  const rewritten = {
    ...ref,
    path: [...keys.map((key) => ({ kind: 'Scalar', value: key, text: '' })), ...ref.path.slice(index)],
  };
  delegated.add(rewritten);
  return evaluate(rewritten, env);
}

// The state a child node contributes beside the base value `baseChild` at the same key. The base value rides
// along unevaluated: whether the child's document is undefined, an object the base keys merge into, or a
// defined non-object shadowing it is decided only where the ref actually reads the document, so a complete
// rule beside the dispatch target is not evaluated merely for ranging over its key. Null when neither a
// child nor a base value stands.
function childState(child, baseChild) {
  if (child === undefined) return baseChild === undefined ? null : { value: baseChild, base: true };
  return { node: child, base: baseChild };
}

// One ground step from a node state at `key`, or null when the ref is undefined there, or DELEGATE at a
// ref-head set. A partial object is read with L010's lookup, insulated from other keys; a key it leaves
// undefined falls to the child node or the base value. Any other rule set's whole value decides: undefined
// (a function, an undefined complete rule) leaves the base value standing, an object merges the base keys
// under its own, a defined non-object shadows the base value whole.
function stepState(state, key, ctx) {
  const { node } = state;
  const baseChild = state.base !== undefined ? baseStep(state.base, key) : undefined;
  if (node.rules === null) return childState(childOf(node, key), baseChild);
  if (isRefSet(node.rules)) return DELEGATE;
  if (node.rules.kind === 'object') {
    const hit = objectHit(node, key, ctx);
    if (hit !== undefined) return { value: hit, base: false };
    return childState(childOf(node, key), baseChild);
  }
  const whole = wholeValue(node.rules, ctx);
  if (whole === undefined) return childState(undefined, baseChild);
  const hit = valueStep(whole, key);
  if (hit !== undefined) return { value: hit, base: false };
  return isObject(whole) ? childState(undefined, baseChild) : null;
}

// The walk state at the concrete prefix `keys`, or DELEGATE at a ref-head set on the way, or null when the
// prefix is already undefined. The base document is tracked alongside the tree at every node, so it merges
// wherever the unbound segment sits, not only at the first node it meets.
function initialState(keys, env) {
  let state = { node: env.ctx.program.tree, base: env.ctx.data };
  for (const key of keys) {
    if (state === null || state === DELEGATE) return state;
    if ('value' in state) {
      const value = state.value === undefined
        ? undefined
        : (state.base ? baseStep : valueStep)(state.value, key);
      state = value === undefined ? null : { value, base: state.base };
    } else {
      state = stepState(state, key, env.ctx);
    }
  }
  if (state !== null && state !== DELEGATE && 'node' in state && isRefSet(state.node.rules)) return DELEGATE;
  return state;
}

// The document a state stands for when the ref ends there: the node's extent or whole value, with the base
// document merged under it at this node.
function documentValue(state, ctx) {
  if ('value' in state) return state.value;
  const doc = state.node.rules !== null ? wholeValue(state.node.rules, ctx) : extent(state.node, ctx);
  return mergeDocument(state.base, doc);
}

// The [key, child, baseValue] triples an unbound segment ranges over at a package node: virtual children and
// base object keys, in OPA's key order, a shared key once.
function* branchKeys(state) {
  const children = [...state.node.children.values()].sort((a, b) => compare(a.key, b.key));
  const baseEntries = isObject(state.base) ? state.base.entries() : [];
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

// The entries an unbound segment ranges over at a rule node: the whole value's entries, with base object keys
// the virtual document does not hold merged in (tagged, so a base-only branch keeps store-path lookup). An
// undefined document ranges over the base value itself; a defined non-object shadows it.
function* ruleEntries(state, ctx) {
  const whole = wholeValue(state.node.rules, ctx);
  if (whole === undefined) {
    for (const [key, value] of entriesOf(state.base)) yield [key, { value, base: true }];
    return;
  }
  const virtual = entriesOf(whole);
  if (!isObject(whole) || !isObject(state.base)) {
    for (const [key, value] of virtual) yield [key, { value, base: false }];
    return;
  }
  const baseEntries = state.base.entries();
  let i = 0;
  let j = 0;
  while (i < virtual.length || j < baseEntries.length) {
    const order = virtual[i] === undefined ? 1
      : baseEntries[j] === undefined ? -1 : compare(virtual[i][0], baseEntries[j][0]);
    if (order < 0) {
      yield [virtual[i][0], { value: virtual[i][1], base: false }];
      i += 1;
    } else if (order > 0) {
      yield [baseEntries[j][0], { value: baseEntries[j][1], base: true }];
      j += 1;
    } else {
      yield [virtual[i][0], { value: virtual[i][1], base: false }];
      i += 1;
      j += 1;
    }
  }
}

function* walkUnbound(state, ref, index, keys, env) {
  const seg = ref.path[index];
  if ('value' in state) return yield* walkValueEntries(state, ref, index, keys, env);
  if (state.node.rules !== null) {
    if (isRefSet(state.node.rules)) return yield* delegate(ref, keys, index, env);
    for (const [key, next] of ruleEntries(state, env.ctx)) {
      for (const bound of match(seg, key, env)) {
        yield* walk(next, ref, index + 1, [...keys, key], bound);
      }
    }
    return;
  }
  if (state.node.children.size === 0 && state.base !== undefined && !isObject(state.base)) {
    // An empty package over a non-object base document is that document, as mergeDocs answers it.
    return yield* walkValueEntries({ value: state.base, base: true }, ref, index, keys, env);
  }
  for (const [key, child, baseChild] of branchKeys(state)) {
    for (const bound of match(seg, key, env)) {
      const next = childState(child, baseChild);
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
  const next = stepState(state, key, env.ctx);
  if (next === DELEGATE) return yield* delegate(ref, nextKeys, index + 1, env);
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
    else if (state !== null) yield* walk(state, ref, prefix.index, prefix.keys, prefix.env);
  }
}

intercept('node', 'Ref', evalVirtualRef);
