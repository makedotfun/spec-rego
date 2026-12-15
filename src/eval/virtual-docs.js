// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs
// over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// A rule-tree node with no rule set of its own stands for the object of its children's documents: a child's rule
// value, or its own extent, with a function and an undefined rule left out. That object is the node's extent, the
// hook registered here, and a ref that ends at such a node, or whose next segment is an unbound variable, reads it
// and walks on in it. So `data.a[k]` over `package a.b` binds `k` to "b" and answers the extent of `a.b`, and
// `data[k].p` dispatches on the package name. The evaluation core's own walk answers a variable segment only over a
// flat package, so a data ref holding an unbound variable in a segment is walked here instead: ground segments go
// down the tree (and the base document beside it), a variable segment reads the node's document -- its extent with
// the base document under it merged in -- and a node holding rules answers with its rule set's value, an object
// rule set by the one key asked for. Every other ref is the core's, unchanged.

import { writtenKey } from '../compiler/modules.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { equal, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';
import { extentOf, nodeDocument, objectRuleLookup, ruleSetValue } from './eval/rules.js';

defineHook('extent', (node, ctx) => extentOf(node, ctx));

// The base document `base` with the extent `ext` over it: objects merge key by key, at any depth, and where the
// extent is no object, or an empty one over a base that is not, the extent (or the base) stands whole.
function merged(base, ext) {
  if (!isObject(base) || !isObject(ext)) return isObject(ext) && ext.size === 0 ? base : ext;
  const byKey = new Map(base.entries().map(([k, v]) => [keyOf(k), [k, v]]));
  for (const [k, v] of ext.entries()) {
    const held = byKey.get(keyOf(k));
    byKey.set(keyOf(k), [k, held === undefined ? v : merged(held[1], v)]);
  }
  return objectOf([...byKey.values()]);
}

// The document of a node with no rule set: its extent, over the base document at its path when there is one.
const documentOf = (node, base, ctx) => (base === undefined ? extentOf(node, ctx) : merged(base, extentOf(node, ctx)));

// Whether `term` holds a variable `env` leaves unbound, anywhere in it.
function hasUnboundVar(term, env) {
  if (term === null || typeof term !== 'object') return false;
  if (Array.isArray(term)) return term.some((part) => hasUnboundVar(part, env));
  if (term.kind === 'Var') return !env.isBound(term.name);
  return Object.values(term).some((part) => hasUnboundVar(part, env));
}

const isUnboundVar = (seg, env) => seg.kind === 'Var' && !env.isBound(seg.name);

// The pairs of the rest of a ref at a node holding an object rule set, the segment at `idx` ground: the value at
// that key alone, so a conflict on another key raises nothing, and a key the rule set leaves undefined is looked
// for among the node's children and the base document, as the core's walk does it.
function* walkObjectNode(path, idx, node, base, env) {
  const lookup = ruleOf('object')?.lookup ?? objectRuleLookup;
  for (const [k, e] of evaluate(path[idx], env)) {
    const hit = lookup(node.rules, k, e.ctx);
    const child = node.children.get(writtenKey(k));
    if (hit === undefined) {
      yield* walkVirtual(path, idx + 1, child, base === undefined ? undefined : baseStep(base, k), e);
      continue;
    }
    const childDoc = child === undefined ? undefined : nodeDocument(child, e.ctx);
    if (childDoc !== undefined && !equal(hit, childDoc)) {
      throw regoError(CODES.evalConflict, 'object keys must be unique');
    }
    yield* walkWithStep(hit, path, idx + 1, e, valueStep);
  }
}

// The pairs of the rest of a ref at a node holding rules: its rule set's value, walked on into. A function is no
// document, so a ref that reaches one is undefined, as it is left out of every extent.
function* walkRuleNode(path, idx, node, base, env) {
  if (node.rules.kind === 'object' && !isUnboundVar(path[idx], env)) {
    yield* walkObjectNode(path, idx, node, base, env);
    return;
  }
  const value = node.rules.kind === 'function' ? undefined : ruleSetValue(node.rules, env.ctx);
  if (value !== undefined) yield* walkWithStep(value, path, idx, env, valueStep);
}

/** The [value, env] pairs of `path` from `idx` on, over the rule-tree `node` and the base document `base`. */
function* walkVirtual(path, idx, node, base, env) {
  if (node === undefined || (node.rules === null && node.children.size === 0)) {
    yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (idx === path.length) {
    const doc = node.rules === null ? documentOf(node, base, env.ctx) : nodeDocument(node, env.ctx);
    if (doc !== undefined) yield [doc, env];
    return;
  }
  if (node.rules !== null) {
    yield* walkRuleNode(path, idx, node, base, env);
    return;
  }
  if (isUnboundVar(path[idx], env)) {
    const doc = documentOf(node, base, env.ctx);
    if (doc !== undefined) yield* walkWithStep(doc, path, idx, env, valueStep);
    return;
  }
  for (const [k, e] of evaluate(path[idx], env)) {
    const child = node.children.get(writtenKey(k));
    yield* walkVirtual(path, idx + 1, child, base === undefined ? undefined : baseStep(base, k), e);
  }
}

// A data ref with an unbound variable in a segment is walked over the tree here; any other ref is the core's. A
// `with data.… as …` override stands in the base document and replaces the rules under its path (L029-with-docs),
// which the core's walk already answers by reading the base document alone, so under an override it keeps the ref.
intercept('node', 'Ref', (ref, env, next) => {
  const isData = ref.head.kind === 'Var' && ref.head.name === 'data' && !env.isBound('data');
  if (!isData || env.ctx.overrides?.length > 0 || !ref.path.some((seg) => hasUnboundVar(seg, env))) return next();
  return walkVirtual(ref.path, 0, env.ctx.program.tree, env.ctx.data, env);
});
