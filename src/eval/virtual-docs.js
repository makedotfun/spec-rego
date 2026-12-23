// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs over
// the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// The extent of a rule-tree node is the object of its children's documents: a child holding rules contributes its
// rule set's value (a function contributes nothing, and neither does a rule set that is undefined), and a child
// holding no rules contributes its own extent, so a package with no rules at all is still `{}`. A conflict among
// the rules under the node is the extent's error, as OPA reports it when the whole document is read.
//
// A ref whose next segment is an unbound variable over such a node (`data.pkg[x]`, `data.a[x].p`, `data[x]`)
// walks the extent, binding the variable to each key in turn: that is dynamic dispatch over the rule tree. Where
// the base document also holds content at that node, the merged document is L020-base-virtual's, and the ref is
// left to the evaluation core, as is every ref the core already walks rightly (a ground segment into a rule, a
// variable over a rule's own value).

import { writtenKey } from '../compiler/modules.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { refPathText } from '../core/text.js';
import { isObject, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';
import { ruleSetValue } from './eval/rules.js';

// The document of a rule set: its whole value, or undefined. The context's cache is asked first, so a value
// another leaf has settled there (a default, an else chain, a ref head) stands; an object or ref rule set the
// cache has no value of is asked of its own evaluator, whose conflict and child-document merging the evaluation
// core's reduced form does not do, and the answer is cached for the core's later reads.
function ruleDocument(ruleSet, ctx) {
  if (ruleSet.kind === 'function') return undefined;
  if (ctx.cache.has(ruleSet)) return ctx.cache.get(ruleSet);
  const kind = ruleSet.kinds?.has('ref') ? 'ref' : ruleSet.kind;
  if (kind !== 'object' && kind !== 'ref') return ruleSetValue(ruleSet, ctx);
  const value = ruleOf(kind).value(ruleSet, ctx);
  ctx.cache.set(ruleSet, value);
  return value;
}

// Extents already worked out under a context, and those being worked out: a rule under a node that reads the
// node's own extent again is recursive, not a document.
const settled = new WeakMap();
const computing = new WeakMap();

function perContext(store, ctx, make) {
  let held = store.get(ctx);
  if (held === undefined) {
    held = make();
    store.set(ctx, held);
  }
  return held;
}

/** The extent of `node` under `ctx`: the object of every child's document, undefined children left out. */
export function extent(node, ctx) {
  if (node.rules !== null) return ruleDocument(node.rules, ctx);
  const done = perContext(settled, ctx, () => new Map());
  if (done.has(node)) return done.get(node);
  const underWay = perContext(computing, ctx, () => new Set());
  if (underWay.has(node)) {
    throw regoError(CODES.recursion, `rule ${refPathText(node.path)} is recursive`);
  }
  underWay.add(node);
  try {
    const pairs = [];
    for (const child of node.children.values()) {
      const document = extent(child, ctx);
      if (document !== undefined) pairs.push([child.key, document]);
    }
    const value = objectOf(pairs);
    done.set(node, value);
    return value;
  } finally {
    underWay.delete(node);
  }
}

defineHook('extent', extent);

// Whether the base document at a node holds nothing the extent would have to merge with.
const baseEmpty = (base) => base === undefined || (isObject(base) && base.size === 0);

// The branches `ref`'s prefix before its first unbound variable segment leads to: each the rule-tree node and
// base document the prefix names, under the env its segments bound. A scalar or bound segment names one child;
// a computed segment (`data[input.pkg][x]`) is evaluated and names one branch per value. Null when a branch
// leaves the packages of the tree (a rule, an empty package, no node), where the core's walk is the right one.
function* prefixBranches(ref, env, node, base, idx, stop) {
  if (idx === stop) {
    yield { node, base, env };
    return;
  }
  if (node === undefined || node.rules !== null || node.children.size === 0) {
    yield null;
    return;
  }
  const segment = ref.path[idx];
  const known = segment.kind === 'Scalar' ? [[segment.value, env]]
    : segment.kind === 'Var' && env.isBound(segment.name) ? [[env.lookup(segment.name), env]]
      : evaluate(segment, env);
  for (const [key, bound] of known) {
    const child = node.children.get(writtenKey(key));
    const baseChild = base === undefined ? undefined : baseStep(base, key);
    yield* prefixBranches(ref, bound, child, baseChild, idx + 1, stop);
  }
}

// A ref that dispatches dynamically, or null: its head is `data`, some segment is an unbound variable, and every
// branch of the prefix before that segment stands on a package node holding no base content (the merged
// document over base content is L020's). The branches are collected before any is walked, so a ref that is not
// this leaf's is handed to the core whole, its prefix segments evaluated there as usual.
function dispatchBranches(ref, env) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return null;
  const stop = ref.path.findIndex((segment) => segment.kind === 'Var' && !env.isBound(segment.name));
  if (stop < 0) return null;
  const branches = [...prefixBranches(ref, env, env.ctx.program.tree, env.ctx.data, 0, stop)];
  const ready = branches.length > 0 && branches.every((branch) => branch !== null
    && branch.node !== undefined && branch.node.rules === null && branch.node.children.size > 0
    && baseEmpty(branch.base));
  return ready ? { branches, stop } : null;
}

intercept('node', 'Ref', function* dispatchRef(ref, env, next) {
  const dispatch = dispatchBranches(ref, env);
  if (dispatch === null) {
    yield* next();
    return;
  }
  for (const branch of dispatch.branches) {
    yield* walkWithStep(extent(branch.node, branch.env.ctx), ref.path, dispatch.stop, branch.env, valueStep);
  }
});
