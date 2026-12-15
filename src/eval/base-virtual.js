// L020-base-virtual: base data and rules under one path, merged (DESIGN.md "Rules and
// documents"). Where a package node also stands over a base document, the document at
// that path holds both sides: base entries the rules do not name, and every virtual
// child read over the base value under its own key, recursively, so a nested package
// merges at every depth rather than only at the top. A variable segment over such a
// node ranges over the union of the base keys (an object's keys, an array's indices)
// and the virtual children, a key held by both sides once, in OPA's total order; a
// segment known at run time dispatches into the merged child it names.
//
// A rule's own document is not merged into from below: a defined complete or set rule
// answers its value, an undefined rule and a function leave the base value standing,
// and a partial object rule answers its entries over the base entries under it (the
// reading its ground-key lookup already gives: a key the rule gives is the rule's, a
// key it does not is the base document's). An extent with no virtual entry at all
// leaves a non-object base value standing, as an empty package does.
//
// Only a ref whose ground prefix ends at a node where both sides stand is taken over
// here; every other ref is the virtual-documents leaf's (or the core's) as before, so
// a document with no base under it reads exactly as L019-virtual-docs left it. A ground
// or bound segment enters only the child it names; an unbound variable segment reads
// the merged document first, so enumerating a merged package evaluates its virtual
// children in key order before any answer is given. A document replaced by
// `with data.… as …` is L029-with-docs' reading: its
// ref intercept stands in front of this one and answers at and below a replaced path
// from the replacement alone, delegating every other ref here, so a merged document
// beside a replacement still merges.

import { writtenKey } from '../compiler/modules.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { compare, equal, isArray, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';

// The value of a rule set through the context cache, which computes the complete and
// set kinds (and a partial object once its leaf's cache is in place); an object set
// asked before that is computed by its own evaluator and cached here. A kind whose
// leaf has not landed answers with that leaf's not-implemented error.
function ruleValue(rs, ctx) {
  if (ctx.cache.has(rs)) return ctx.cache.get(rs);
  const entry = ruleOf(rs.kind);
  const value = typeof entry?.value === 'function' ? entry.value(rs, ctx) : entry(rs, ctx);
  ctx.cache.set(rs, value);
  return value;
}

// The base value under `key` of `base`, read as the store reads a path, or undefined.
const under = (base, key) => (base === undefined ? undefined : baseStep(base, key));

// The [key, value] entries a base value ranges over: an object's entries, an array's
// indices, nothing for a scalar.
function baseEntries(base) {
  if (isObject(base)) return base.entries();
  if (isArray(base)) return base.map((value, i) => [num(i), value]);
  return [];
}

// A node's virtual children in key order, equal keys written differently (`p[1]`
// beside `p[1.0]`) kept apart: an extent reads both, the later document standing
// under the first spelling.
const sortedChildren = (node) => [...node.children.values()]
  .sort((a, b) => compare(a.key, b.key));

// The child standing for each key of a node being enumerated. Every child is read
// (enumerating reads the merged document first); where equal keys are written
// differently, the last child with a virtual document of its own stands, under the
// first spelling, and a later child with none leaves the earlier one's standing.
function selectedChildren(node, base, ctx) {
  const groups = new Map();
  for (const child of sortedChildren(node)) {
    const id = keyOf(child.key);
    if (!groups.has(id)) groups.set(id, { key: child.key, children: [] });
    groups.get(id).children.push(child);
  }
  return [...groups.values()].map(({ key, children }) => {
    let selected = children[children.length - 1];
    for (const child of children) {
      if (documentInfo(child, under(base, key), ctx).virtual) selected = child;
    }
    return { key, child: selected };
  });
}

// Records `value` under `key` in the entry map `pairs`, keeping the first spelling.
function put(pairs, key, value) {
  const id = keyOf(key);
  pairs.set(id, [pairs.get(id)?.[0] ?? key, value]);
}

// The merged document of a partial object rule: its entries over the base entries
// under it, a child document merged over the base value under the child's key. A
// partial object always gives a virtual document, its empty value included.
function objectDocument(node, base, ctx) {
  const pairs = new Map();
  if (isObject(base)) for (const [key, value] of base.entries()) put(pairs, key, value);
  for (const [key, value] of ruleValue(node.rules, ctx).entries()) put(pairs, key, value);
  for (const child of sortedChildren(node)) {
    const info = documentInfo(child, under(base, child.key), ctx);
    if (info.virtual) put(pairs, child.key, info.value);
  }
  const value = pairs.size === 0 && base !== undefined && !isObject(base)
    ? base
    : objectOf([...pairs.values()]);
  return { value, virtual: true };
}

// The merged document at a tree node over the base value `base`, with whether the
// virtual side gives a document of its own: an undefined rule and a function give
// none, so the base value stands and an earlier equal-spelled sibling's document is
// left standing; a package always gives one, its extent, even over a scalar base.
function documentInfo(node, base, ctx) {
  if (node === undefined) return { value: base, virtual: false };
  if (node.rules !== null) {
    if (node.rules.kind === 'function') return { value: base, virtual: false };
    if (node.rules.kind === 'object') return objectDocument(node, base, ctx);
    const value = ruleValue(node.rules, ctx);
    return value === undefined ? { value: base, virtual: false } : { value, virtual: true };
  }
  if (node.children.size === 0) {
    return { value: base === undefined ? objectOf() : base, virtual: true };
  }
  const pairs = new Map();
  for (const child of sortedChildren(node)) {
    const info = documentInfo(child, under(base, child.key), ctx);
    if (info.virtual) put(pairs, child.key, info.value);
  }
  if (isObject(base)) {
    for (const [key, value] of base.entries()) {
      if (!pairs.has(keyOf(key))) put(pairs, key, value);
    }
  }
  const value = pairs.size === 0 && base !== undefined && !isObject(base)
    ? base
    : objectOf([...pairs.values()]);
  return { value, virtual: true };
}

// The merged document at a tree node over the base value `base`, or undefined when
// neither side gives one (an undefined rule or a function with no base under it).
const document = (node, base, ctx) => documentInfo(node, base, ctx).value;

// The design's merge hook: the document of `node` with `base` merged under it.
defineHook('merge', (base, node, ctx) => document(node, base, ctx));

const isUnboundVar = (term, env) => term.kind === 'Var' && !env.isBound(term.name);

// A variable segment over a package node: the union of its base keys and virtual
// children, each entered with the rest of the ref.
function* rangePackage(node, base, path, idx, env) {
  const entries = new Map();
  for (const { key, child } of selectedChildren(node, base, env.ctx)) {
    entries.set(keyOf(key), { key, child, base: under(base, key) });
  }
  for (const [key, value] of baseEntries(base)) {
    const id = keyOf(key);
    if (!entries.has(id)) entries.set(id, { key, child: undefined, base: value });
  }
  const ordered = [...entries.values()].sort((a, b) => compare(a.key, b.key));
  for (const entry of ordered) {
    yield* walk(path, idx + 1, entry.child, entry.base, env.bind(path[idx].name, entry.key));
  }
}

// A variable segment over a partial object rule: the union of the rule's keys, its
// children's keys and the base keys under it.
function* rangeObject(node, base, path, idx, env) {
  const entries = new Map();
  for (const [key, value] of baseEntries(base)) {
    entries.set(keyOf(key), { key, child: undefined, held: value, step: baseStep });
  }
  for (const [key, value] of ruleValue(node.rules, env.ctx).entries()) {
    entries.set(keyOf(key), { key, child: undefined, held: value, step: valueStep });
  }
  for (const { key, child } of selectedChildren(node, base, env.ctx)) {
    entries.set(keyOf(key), { key, child, held: under(base, key), step: baseStep });
  }
  const ordered = [...entries.values()].sort((a, b) => compare(a.key, b.key));
  for (const entry of ordered) {
    const bound = env.bind(path[idx].name, entry.key);
    if (entry.child !== undefined) yield* walk(path, idx + 1, entry.child, entry.held, bound);
    else yield* walkWithStep(entry.held, path, idx + 1, bound, entry.step);
  }
}

// One key of a partial object rule, known at run time: that key alone is evaluated.
// A key the rule gives is the rule's (a child document beside it must agree, and is
// then read merged over the base value under it); a key it does not give is read
// among the node's children and the base document.
function* objectKey(node, base, path, idx, env) {
  const lookup = ruleOf('object').lookup;
  for (const [key, e] of evaluate(path[idx], env)) {
    const hit = lookup(node.rules, key, e.ctx);
    const child = node.children.get(writtenKey(key));
    if (hit === undefined || child !== undefined) {
      if (hit !== undefined) {
        const own = document(child, undefined, e.ctx);
        if (own !== undefined && !equal(hit, own)) {
          throw regoError(CODES.evalConflict, 'object keys must be unique');
        }
      }
      yield* walk(path, idx + 1, child, under(base, key), e);
    } else {
      yield* walkWithStep(hit, path, idx + 1, e, valueStep);
    }
  }
}

// A ref that has arrived at a node holding rules, segments `path[idx:]` still to read.
function* inRuleNode(node, base, path, idx, env) {
  const { kind } = node.rules;
  if (kind === 'function') {
    if (base !== undefined) yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (kind === 'object' && idx < path.length) {
    if (isUnboundVar(path[idx], env)) yield* rangeObject(node, base, path, idx, env);
    else yield* objectKey(node, base, path, idx, env);
    return;
  }
  const value = kind === 'object' ? document(node, base, env.ctx) : ruleValue(node.rules, env.ctx);
  if (value !== undefined) yield* walkWithStep(value, path, idx, env, valueStep);
  else if (base !== undefined) yield* walkWithStep(base, path, idx, env, baseStep);
}

// The [value, env] pairs of a ref into `data` with segments `path[idx:]` remaining,
// at the tree `node` (or undefined) with the base value `base` under it.
function* walk(path, idx, node, base, env) {
  if (node === undefined || (node.rules === null && node.children.size === 0)) {
    const value = base === undefined && node !== undefined ? objectOf() : base;
    if (value !== undefined) yield* walkWithStep(value, path, idx, env, baseStep);
    return;
  }
  if (idx === path.length) {
    const doc = document(node, base, env.ctx);
    if (doc !== undefined) yield [doc, env];
    return;
  }
  if (node.rules !== null) {
    yield* inRuleNode(node, base, path, idx, env);
    return;
  }
  if (isUnboundVar(path[idx], env)) {
    yield* rangePackage(node, base, path, idx, env);
    return;
  }
  for (const [key, e] of evaluate(path[idx], env)) {
    yield* walk(path, idx + 1, node.children.get(writtenKey(key)), under(base, key), e);
  }
}

// Whether this leaf reads `ref`: a ref into `data` whose ground prefix ends at a node
// where virtual documents and a base document both stand (an empty base object
// stands for none, as in L019-virtual-docs).
function merged(ref, env) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return false;
  let node = env.ctx.program.tree;
  let base = env.ctx.data;
  if (!isObject(base) || base.size === 0) return false;
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar') break;
    node = node?.children.get(writtenKey(seg.value));
    base = under(base, seg.value);
  }
  const virtual = node !== undefined && (node.rules !== null || node.children.size > 0);
  return virtual && base !== undefined && !(isObject(base) && base.size === 0);
}

intercept('node', 'Ref', (ref, env, next) => (merged(ref, env)
  ? walk(ref.path, 0, env.ctx.program.tree, env.ctx.data, env)
  : next()));
