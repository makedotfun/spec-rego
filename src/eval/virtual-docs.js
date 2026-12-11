// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs
// over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// A node with no rules of its own answers its extent: an object of every child's document, recursively; a child
// whose rules are undefined and a function contribute no key, an empty package or partial rule contributes `{}`.
// A ref into `data` walks segment by segment over tree and base document together: a ground segment names one
// child (or one key of an object/ref rule set, looked up alone, so another key's conflict is not raised), a
// variable ranges over the keys there, each child asked for only as iteration reaches it. A ref rule set
// (`p.q[x].r := v`) contributes the nested object its heads build, merged with ground rules below it, until
// L018-ref-heads lands and its evaluator answers for that kind instead.

import { writtenKey } from '../compiler/modules.js';
import { defaultValue } from '../core/definitions.js';
import { Env } from '../core/env.js';
import { CODES, RegoError, regoError } from '../core/errors.js';
import { evalBody, evaluate, intercept } from '../core/eval.js';
import { landedRule } from '../core/landed.js';
import { num } from '../core/number.js';
import { defineHook } from '../core/registry.js';
import { headValues } from '../core/rule-values.js';
import { refPathText } from '../core/text.js';
import { compare, equal, isArray, isObject, keyOf, objectOf, setOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';
import { ruleSetValue } from './eval/rules.js';

const CONFLICT = 'object keys must be unique';

// Rule values per context, and those under way there: reading one's own document again is the recursion error.
const computed = new WeakMap();
const underWay = new WeakMap();

function stateOf(ctx) {
  if (!computed.has(ctx)) { computed.set(ctx, new Map()); underWay.set(ctx, []); }
  return { values: computed.get(ctx), stack: underWay.get(ctx) };
}

function recursionError(rs, stack) {
  const cycle = [...stack.slice(stack.indexOf(rs)), rs].map((s) => refPathText(s.path)).join(' -> ');
  return regoError(CODES.recursion, `rule ${refPathText(rs.path)} is recursive: ${cycle}`);
}

const sortedChildren = (node) => [...node.children.values()].sort((a, b) => compare(a.key, b.key));

/** The extent of `node`: an object of every child's document that is defined. */
function extent(node, ctx) {
  if (node.rules !== null) return documentOf(node, ctx);
  const pairs = sortedChildren(node).map((child) => [child.key, documentOf(child, ctx)]);
  return objectOf(pairs.filter(([, value]) => value !== undefined));
}

/** The document `node` contributes: its extent, its rule set's value, or undefined for a function. */
function documentOf(node, ctx) {
  if (node.rules === null) return extent(node, ctx);
  return node.rules.kind === 'function' ? undefined : ruleValue(node, ctx);
}

// The rule set's value, from its kind's landed leaf else the core's reduced answer; cached per context and in
// the context's own cache for the core's readers.
function ruleValue(node, ctx) {
  const rs = node.rules;
  const { values, stack } = stateOf(ctx);
  if (values.has(rs)) return values.get(rs);
  if (stack.includes(rs)) throw recursionError(rs, stack);
  // Read a held value from the core cache: re-asking the complete leaf mid-trampoline demands it for ever.
  if (ctx.cache.has(rs)) {
    let held = ctx.cache.get(rs);
    if (held === undefined && rs.default !== null) held = defaultValue(rs, ctx);
    values.set(rs, held);
    return held;
  }
  stack.push(rs);
  try {
    let value = computeValue(node, ctx);
    if (value === undefined && rs.default !== null) value = defaultValue(rs, ctx);
    ctx.cache.set(rs, value);
    value = ctx.cache.has(rs) ? ctx.cache.get(rs) : value;
    values.set(rs, value);
    return value;
  } finally {
    stack.pop();
  }
}

function computeValue(node, ctx) {
  const rs = node.rules;
  const landed = landedRule(rs.kind, 'value');
  if (landed !== undefined) {
    // Object values merge children through the core: cache those documents first, as computed here.
    if (rs.kind === 'object') seedDescendants(node, ctx);
    return landed(rs, ctx);
  }
  if (rs.kind === 'ref') return refValue(node, ctx, null);
  return ruleSetValue(rs, ctx);
}

function seedDescendants(node, ctx) {
  for (const child of node.children.values()) {
    if (child.rules !== null && child.rules.kind !== 'function') ctx.cache.set(child.rules, documentOf(child, ctx));
    seedDescendants(child, ctx);
  }
}

// One rule's [keys, leaf] per body answer: head segments past the ground prefix, value or `contains` element last.
function* contributions(rule, ctx) {
  const ground = rule.ref.path.findIndex((seg) => seg.kind !== 'Scalar');
  const rest = ground < 0 ? [] : rule.ref.path.slice(ground);
  const leaf = rule.key ?? rule.value ?? { kind: 'Scalar', value: true, text: 'true' };
  for (const env of evalBody(rule.body, Env.of(ctx))) {
    for (const values of headValues([...rest, leaf], env)) yield [values.slice(0, rest.length), values[rest.length]];
  }
}

const isBuiltinError = (err) => err instanceof RegoError
  && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);

// Inserts a contribution into the nested Map `into` at `keys`; differing leaves, or leaf against object, conflict.
function insertRef(into, keys, leaf, isSet, rs, trail = []) {
  const [key, ...rest] = keys;
  const id = keyOf(key);
  let entry = into.get(id);
  if (entry === undefined) {
    entry = [key, rest.length > 0 ? new Map() : { values: [], isSet }];
    into.set(id, entry);
  }
  const held = entry[1];
  if (rest.length > 0) {
    if (!(held instanceof Map)) throw regoError(CODES.evalConflict, CONFLICT);
    insertRef(held, rest, leaf, isSet, rs, [...trail, key]);
    return;
  }
  if (held instanceof Map) throw regoError(CODES.evalConflict, CONFLICT);
  if (held.isSet !== isSet) throw regoError(CODES.evalConflict, CONFLICT);
  if (!isSet && held.values.length > 0 && !equal(held.values[0], leaf)) {
    const where = refPathText([...rs.path, ...trail, key]);
    throw regoError(CODES.evalConflict, `rule ${where} produced conflicting values`);
  }
  held.values.push(leaf);
}

function heldValue(held) {
  if (held instanceof Map) return objectOf([...held.values()].map(([k, v]) => [k, heldValue(v)]));
  return held.isSet ? setOf(held.values) : held.values[0];
}

// A ref rule set's document merged with its children's, or with `only` a key, the value under that key alone.
function refValue(node, ctx, only) {
  const rs = node.rules;
  const root = new Map();
  for (const rule of rs.rules) {
    try {
      for (const [keys, leaf] of contributions(rule, ctx)) {
        if (only === null || equal(keys[0], only)) insertRef(root, keys, leaf, rule.key !== null, rs);
      }
    } catch (err) {
      if (!isBuiltinError(err)) throw err;
      ctx.builtinErrors.push(err);
      if (ctx.strict) throw err;
    }
  }
  if (only !== null) {
    const entry = root.get(keyOf(only));
    return entry === undefined ? undefined : heldValue(entry[1]);
  }
  let value = heldValue(root);
  for (const child of sortedChildren(node)) {
    const doc = documentOf(child, ctx);
    if (doc !== undefined) value = mergeUnder(value, child, doc);
  }
  return value;
}

// `doc`, the document of `child`, merged into the object `value` under the child's key.
function mergeUnder(value, child, doc) {
  const held = value.get(child.key);
  if (held === undefined) return objectOf([...value.entries(), [child.key, doc]]);
  return objectOf(value.entries().map(([k, v]) => [k, equal(k, child.key) ? mergeValues(v, child, doc) : v]));
}

function mergeValues(held, child, doc) {
  if (isObject(held) && isObject(doc)) {
    let out = held;
    for (const [k, v] of doc.entries()) out = mergeUnder(out, { key: k, rules: null }, v);
    return out;
  }
  const whole = child.rules !== null && child.rules.kind !== 'object' && child.rules.kind !== 'ref';
  if (whole && equal(held, doc)) return held;
  throw regoError(CODES.evalConflict, CONFLICT);
}

// Base merged under virtual: objects merge recursively, else virtual replaces; empty virtual leaves base.
function mergeBase(base, ext) {
  if (!isObject(base) || !isObject(ext)) return ext;
  if (ext.size === 0) return base;
  const pairs = new Map(base.entries().map(([k, v]) => [keyOf(k), [k, v]]));
  for (const [k, v] of ext.entries()) {
    const known = pairs.get(keyOf(k));
    pairs.set(keyOf(k), [known?.[0] ?? k, known === undefined ? v : mergeBase(known[1], v)]);
  }
  return objectOf(pairs.values());
}

function nodeDocument(node, base, ctx) {
  const doc = documentOf(node, ctx);
  if (doc === undefined) return base;
  return base === undefined ? doc : mergeBase(base, doc);
}

const walkValue = (value, path, idx, env) => walkWithStep(value, path, idx, env, valueStep);
const walkBase = (base, path, idx, env) => walkWithStep(base, path, idx, env, baseStep);

// Entries a variable ranges over at a rule-less node: child and base keys in order, shared keys once; equal
// child keys (`1`, `1.0`) are one entry, later document under the first spelling, as in the extent.
function varEntries(node, base) {
  const byKey = new Map();
  for (const child of sortedChildren(node)) {
    const known = byKey.get(keyOf(child.key));
    byKey.set(keyOf(child.key), { key: known?.key ?? child.key, child, base: undefined });
  }
  const basePairs = isObject(base) ? base.entries()
    : isArray(base) ? base.map((v, i) => [num(i), v]) : [];
  for (const [key, v] of basePairs) {
    const known = byKey.get(keyOf(key));
    if (known === undefined) byKey.set(keyOf(key), { key, child: undefined, base: v });
    else known.base = v;
  }
  return [...byKey.values()].sort((a, b) => compare(a.key, b.key));
}

function* walkVar(node, base, path, idx, env) {
  const name = path[idx].name;
  for (const entry of varEntries(node, base)) {
    const bound = env.bind(name, entry.key);
    if (entry.child === undefined) yield* walkBase(entry.base, path, idx + 1, bound);
    else yield* walk(entry.child, entry.base, path, idx + 1, bound);
  }
}

// One ground key of an object/ref rule set, merged with a same-key child; else the child/base walk.
function* walkKey(node, base, path, idx, env, key, e) {
  const rs = node.rules;
  const child = node.children.get(writtenKey(key));
  const baseChild = base === undefined ? undefined : baseStep(base, key);
  const hit = rs.kind === 'object'
    ? (landedRule('object', 'lookup')?.(rs, key, e.ctx) ?? undefined)
    : refValue(node, e.ctx, key);
  if (hit === undefined) { yield* walk(child, baseChild, path, idx + 1, e); return; }
  let value = hit;
  if (child !== undefined) {
    const doc = documentOf(child, e.ctx);
    if (doc !== undefined && rs.kind === 'object' && !equal(hit, doc)) throw regoError(CODES.evalConflict, CONFLICT);
    if (doc !== undefined && rs.kind === 'ref') value = mergeValues(hit, child, doc);
  }
  if (baseChild !== undefined) value = mergeBase(baseChild, value);
  yield* walkValue(value, path, idx + 1, e);
}

function* walkRule(node, base, path, idx, env) {
  const { kind } = node.rules;
  if (kind === 'function') return;
  if (kind === 'object' || kind === 'ref') {
    const seg = path[idx];
    if (seg.kind === 'Var' && !env.isBound(seg.name)) {
      yield* walkValue(nodeDocument(node, base, env.ctx), path, idx, env);
      return;
    }
    for (const [key, e] of evaluate(seg, env)) yield* walkKey(node, base, path, idx, env, key, e);
    return;
  }
  const value = ruleValue(node, env.ctx);
  if (value === undefined) yield* walkBase(base, path, idx, env);
  else yield* walkValue(value, path, idx, env);
}

function* walk(node, base, path, idx, env) {
  if (node === undefined) { yield* walkBase(base, path, idx, env); return; }
  if (idx === path.length) {
    const doc = nodeDocument(node, base, env.ctx);
    if (doc !== undefined) yield [doc, env];
    return;
  }
  if (node.rules !== null) { yield* walkRule(node, base, path, idx, env); return; }
  const seg = path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) { yield* walkVar(node, base, path, idx, env); return; }
  for (const [key, e] of evaluate(seg, env)) {
    const baseChild = base === undefined ? undefined : baseStep(base, key);
    yield* walk(node.children.get(writtenKey(key)), baseChild, path, idx + 1, e);
  }
}

defineHook('extent', extent);

// A ref into `data` is this leaf's walk; every other ref is the evaluation core's, as before.
intercept('node', 'Ref', (ref, env, next) => {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  return walk(env.ctx.program.tree, env.ctx.data, ref.path, 0, env);
});
