// L019-virtual-docs: Virtual documents (DESIGN.md "Rules and documents"): a ref that stops
// above rules answers the package as an object, a variable in a ref over the rule tree ranges
// over the documents under it, and a segment whose value is only known at run time dispatches
// to whatever document it names.
//
// The extent of a tree node is the object of its children's documents: a child rule set's
// value (a complete rule that is undefined, and a function, contribute nothing; a partial set
// or object contributes its empty value), or, for a child with no rules of its own, its own
// extent, so an empty package is `{}` and the packages above a lone function are objects
// holding objects. Building an extent evaluates every child, as reading the whole document
// must. A ground or bound segment descends into the one child it names, so a conflicting or
// failing rule in a sibling subtree the ref never enters raises nothing. An unbound variable
// segment instead reads the node's extent and walks on in it (DESIGN.md "Documents"), so
// enumerating a package evaluates its children in key order before any answer is given. A
// segment that dispatches to a function is undefined: a function is not a document.
//
// Where the base document also stands under a node, merging the two is L020-base-virtual's:
// this leaf leaves the evaluation core's reading of that case exactly as it found it, and
// only ranges over the virtual children where no base document stands (an empty base object
// stands for none).

import { writtenKey } from '../compiler/modules.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { compare, equal, isObject, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkData, walkWithStep } from './eval/lookup.js';
import { mergeDocs } from './eval/rules.js';

// The value of the rule set `rs` under `ctx`, or undefined. The context's cache answers for
// the kinds it computes itself (complete, set, and an object set once its leaf's cache is in
// place); an object set asked before that is computed by its own evaluator and cached here,
// so its children and its key conflict are read as that leaf reads them. A kind whose leaf
// has not landed answers with that leaf's not-implemented error, as its stub does.
function ruleValue(rs, ctx) {
  if (ctx.cache.has(rs)) return ctx.cache.get(rs);
  const entry = ruleOf(rs.kind);
  const value = typeof entry?.value === 'function' ? entry.value(rs, ctx) : entry(rs, ctx);
  ctx.cache.set(rs, value);
  return value;
}

// The document the tree node `node` contributes to the extent above it, or undefined when it
// contributes none (a function, an undefined complete rule).
function nodeDocument(node, ctx) {
  if (node.rules === null) return extent(node, ctx);
  const value = node.rules.kind === 'function' ? undefined : ruleValue(node.rules, ctx);
  if (value !== undefined || node.children.size === 0) return value;
  // A function or an undefined rule contributes no document of its own, but documents
  // below it still stand in the extent above it.
  return extent(node, ctx);
}

defineHook('extent', extent);

// Whether no base document stands at a node: none at all, or the empty object the base
// document starts as, which merges with the virtual document as nothing.
const noBase = (base) => base === undefined || (isObject(base) && base.size === 0);

/**
 * The extent of a tree node: an object of every child's document, read in key order
 * (DESIGN.md "Rules and documents"). Two children whose keys are equal values written
 * differently (a complete rule `p[1]` beside `p[1.0]`) are one entry of the extent: both
 * are read, the later child's document stands under the first spelling, and a later child
 * with no document leaves the earlier child's standing.
 */
function extent(node, ctx) {
  const children = [...node.children.values()].sort((a, b) => compare(a.key, b.key));
  const pairs = children
    .map((child) => [child.key, nodeDocument(child, ctx)])
    .filter(([, value]) => value !== undefined);
  return objectOf(pairs);
}

// The [value, env] pairs of the rest of a ref, from its `idx`-th segment on, read in the
// document `value` as into any value.
const inValue = (value, path, idx, env) => walkWithStep(value, path, idx, env, valueStep);

const isUnboundVar = (term, env) => term.kind === 'Var' && !env.isBound(term.name);

// A ref that has arrived at a node holding rules, with segments `path[idx:]` still to read.
function* inRuleNode(node, base, path, idx, env) {
  const rs = node.rules;
  if (rs.kind === 'function') {
    // A function is not a document; only a base document under the same path can answer.
    if (base !== undefined) yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (rs.kind === 'object' && idx < path.length && !isUnboundVar(path[idx], env)) {
    yield* inObjectNode(node, base, path, idx, env);
    return;
  }
  const value = ruleValue(rs, env.ctx);
  if (value !== undefined) yield* inValue(value, path, idx, env);
}

// One ground key of a partial object rule: that key alone is evaluated, so a conflict on
// another key raises nothing here. A key the rule does not give is read among the node's
// children and the base document; a key both the rule and a child document give must agree.
function* inObjectNode(node, base, path, idx, env) {
  const lookup = ruleOf('object').lookup;
  for (const [key, e] of evaluate(path[idx], env)) {
    const hit = lookup(node.rules, key, e.ctx);
    const child = node.children.get(writtenKey(key));
    if (hit === undefined) {
      const baseChild = base !== undefined ? baseStep(base, key) : undefined;
      yield* walk(path, idx + 1, child, baseChild, e);
      continue;
    }
    const childValue = child === undefined ? undefined : nodeDocument(child, e.ctx);
    if (childValue !== undefined && !equal(hit, childValue)) {
      throw regoError(CODES.evalConflict, 'object keys must be unique');
    }
    yield* inValue(hit, path, idx + 1, e);
  }
}

// The [value, env] pairs of a ref into `data` whose segments `path[idx:]` remain, at the
// tree `node` (or undefined where the tree has none) with the base document `base` under it.
function* walk(path, idx, node, base, env) {
  if (node === undefined || (node.rules === null && node.children.size === 0)) {
    yield* walkData(path, idx, node, base, env);
    return;
  }
  if (idx === path.length) {
    if (node.rules !== null) yield* inRuleNode(node, base, path, idx, env);
    else yield [noBase(base) ? extent(node, env.ctx) : mergeDocs(base, node, env.ctx), env];
    return;
  }
  if (node.rules !== null) {
    yield* inRuleNode(node, base, path, idx, env);
    return;
  }
  if (isUnboundVar(path[idx], env)) {
    // Enumerating a package reads its extent first; merging a base document into that
    // enumeration is L020's, so a node with base under it keeps the core's reading.
    if (noBase(base)) yield* inValue(extent(node, env.ctx), path, idx, env);
    else yield* walkData(path, idx, node, base, env);
    return;
  }
  for (const [key, e] of evaluate(path[idx], env)) {
    const child = node.children.get(writtenKey(key));
    const baseChild = base !== undefined ? baseStep(base, key) : undefined;
    yield* walk(path, idx + 1, child, baseChild, e);
  }
}

// A ref into `data` is walked over the rule tree as above; every other ref (into `input`, a
// local that shadows `data`, a composite head) is the evaluation core's, as before.
intercept('node', 'Ref', (ref, env, next) => {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  return walk(ref.path, 0, env.ctx.program.tree, env.ctx.data, env);
});
