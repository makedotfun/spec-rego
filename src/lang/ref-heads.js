// L018-ref-heads: General ref heads: `p.q[x].r := v`, `a.b contains x`, variables anywhere in
// a head (DESIGN.md "Rules and documents").
//
// A ref rule set sits at its head's ground prefix (`p.q[x].r` at `p.q`); its value is the
// nested structure its definitions build under that place. Each body answer evaluates the
// remaining head segments and the head's value (or its `contains` element, which makes the
// leaf a set) and puts that leaf at the end of the segment path. The documents of the tree
// nodes under the rule set -- a ground rule overlapping the dynamic paths, `p.a.r := 0`
// beside `p[q].r := i` -- merge into the same structure at their keys, so an overlap that
// agrees stands, a set rule unions with a `contains` leaf, and an overlap that disagrees is
// the conflict error. No contribution at all is undefined, not an empty object.
//
// The evaluation core asks a rule set's value through the context's cache, which knows the
// complete and set kinds; like the partial object leaf, this leaf wraps that cache (once a
// context, when a ref is first read under it) so a ref rule set is computed here and kept
// there. The structure itself is kept beside it, so a ref document merged into an enclosing
// one keeps which of its parts are whole values and which are partial.

import { treeNodeAt } from '../compiler/modules.js';
import { Env } from '../core/env.js';
import { CODES, RegoError, regoError } from '../core/errors.js';
import { evalBody, intercept } from '../core/eval.js';
import { defineRule } from '../core/registry.js';
import { headValues } from '../core/rule-values.js';
import { refPathText } from '../core/text.js';
import { nodeDocument } from '../eval/eval/rules.js';
import {
  emptyObject, insert, materialize, partialObject, partialSet, whole,
} from './ref-heads/structure.js';

const stacks = new WeakMap();
const structures = new WeakMap();
const cacheWrapped = new WeakSet();

// A builtin's failure inside a rule is not the rule's failure: not strict, that answer is
// simply undefined and what was collected before it stands, with the error set aside; strict,
// it stops the query as itself. Every other RegoError passes straight through. Answers
// whether `err` was set aside that way.
function setAside(ctx, err) {
  if (!(err instanceof RegoError)) return false;
  if (err.code !== CODES.evalType && err.code !== CODES.evalBuiltin) return false;
  ctx.builtinErrors.push(err);
  return !ctx.strict;
}

// The head segments past the ground prefix the rule set already sits at: `p.q[x].r` gives
// the `x` and `r` terms, whose values are the path under the rule set.
function dynamicSegments(rule) {
  const path = rule.ref.path;
  let ground = 0;
  while (ground < path.length && path[ground].kind === 'Scalar') ground += 1;
  return path.slice(ground);
}

// Every contribution of one definition, merged into the structure `root` stands for.
function collect(rule, ctx, root) {
  const segments = dynamicSegments(rule);
  const leafTerm = rule.key ?? rule.value;
  const terms = leafTerm === null ? segments : [...segments, leafTerm];
  try {
    for (const env of evalBody(rule.body, Env.of(ctx))) {
      try {
        for (const values of headValues(terms, env)) {
          const leafValue = leafTerm === null ? true : values[values.length - 1];
          const leaf = rule.key === null ? whole(leafValue) : partialSet([leafValue]);
          root.node = insert(root.node, values.slice(0, segments.length), leaf);
        }
      } catch (err) {
        if (!setAside(ctx, err)) throw err;
      }
    }
  } catch (err) {
    if (!setAside(ctx, err)) throw err;
  }
}

// The structure of a tree node's document, or undefined when the node defines none: a ref
// node's own structure, a set or object node's partial document, a complete node's whole
// value, and under a node with no rules the extent of its children.
function documentStructure(node, ctx) {
  const rs = node.rules;
  if (rs === null) {
    const root = { node: null };
    for (const child of node.children.values()) {
      const childStructure = documentStructure(child, ctx);
      if (childStructure !== undefined) root.node = insert(root.node, [child.key], childStructure);
    }
    return root.node ?? emptyObject();
  }
  if (rs.kind === 'function') return undefined;
  if (rs.kind === 'ref') return computeStructure(rs, ctx) ?? undefined;
  const doc = nodeDocument(node, ctx);
  if (doc === undefined) return undefined;
  if (rs.kind === 'set') return partialSet(doc.values());
  if (rs.kind === 'object') return partialObject(doc);
  return whole(doc);
}

function computeStructure(rs, ctx) {
  ensureCache(ctx);
  let known = structures.get(ctx);
  if (known === undefined) {
    known = new Map();
    structures.set(ctx, known);
  }
  if (known.has(rs)) return known.get(rs);
  const stack = stacks.get(ctx) ?? stacks.set(ctx, []).get(ctx);
  if (stack.includes(rs)) {
    let cycle = refPathText(rs.path);
    for (let i = stack.length - 1; stack[i] !== rs; i -= 1) {
      cycle = `${refPathText(stack[i].path)} -> ${cycle}`;
    }
    throw regoError(CODES.recursion,
      `rule ${refPathText(rs.path)} is recursive: ${refPathText(rs.path)} -> ${cycle}`);
  }
  stack.push(rs);
  try {
    const root = { node: null };
    for (const rule of rs.rules) collect(rule, ctx, root);
    const node = treeNodeAt(ctx.program.tree, rs.path);
    for (const child of node?.children.values() ?? []) {
      const childStructure = documentStructure(child, ctx);
      if (childStructure !== undefined) root.node = insert(root.node, [child.key], childStructure);
    }
    known.set(rs, root.node);
    return root.node;
  } finally {
    stack.pop();
  }
}

/** The value of a ref rule set under `ctx`, or undefined when nothing contributes. */
function refValue(rs, ctx) {
  const structure = computeStructure(rs, ctx);
  return structure === null ? undefined : materialize(structure);
}

// Puts this leaf in front of `ctx`'s rule cache: a ref rule set asked for there is computed
// here and kept in the cache behind it; every other kind is the cache's own business.
function ensureCache(ctx) {
  if (cacheWrapped.has(ctx)) return;
  cacheWrapped.add(ctx);
  const inner = ctx.cache;
  ctx.cache = {
    has(rs) {
      if (inner.has(rs)) return true;
      if (rs === null || typeof rs !== 'object' || rs.kind !== 'ref') return false;
      inner.set(rs, refValue(rs, ctx));
      return true;
    },
    get: (rs) => inner.get(rs),
    set: (rs, value) => {
      inner.set(rs, value);
      return ctx.cache;
    },
    delete: (rs) => inner.delete(rs),
    clear: () => inner.clear(),
    get size() {
      return inner.size;
    },
  };
}

intercept('node', 'Ref', (ref, env, next) => {
  ensureCache(env.ctx);
  return next();
});

defineRule('ref', { value: refValue });
