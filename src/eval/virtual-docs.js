// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs
// over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// The extent of a rule-tree node is one object of every child's document: a child holding rules contributes its
// rule set's value (a function contributes nothing, an undefined rule is absent), a child holding no rules
// contributes its own extent — {} for a package without rules. The base document is no part of an extent;
// merging it under the virtual document is L020's hook.
//
// A ref segment with an unbound name over a virtual node ranges over the keys of the node's document, nested
// packages exactly like flat ones: `data.test.a[k]` binds k to every child of a. The seed's walk iterates the
// base document alone once a node has children of its own, so such refs answer nothing. This leaf intercepts
// data refs whose first unbound segment stands at or below a rule-tree node: it reads the document at the
// ground prefix before that segment — rules evaluated, the base document merged as the core merges it — and
// walks the rest of the ref into that value, matching the segment against each key. Ground refs, and refs
// whose unbound segment stands in the base document alone, are left to the core's walk unchanged.

import { Env } from '../core/env.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { bareNames } from '../core/iteration.js';
import { defineHook } from '../core/registry.js';
import { nodeAt } from '../core/rule-tree.js';
import { entriesOf } from '../core/rule-values.js';
import { EMPTY_OBJECT, objectOf } from '../core/value.js';
import { dataAt } from './eval.js';
import { valueStep, walkWithStep } from './eval/lookup.js';

/** The extent of `node`: an object of every child's virtual document, undefined children absent. */
function extent(node, ctx) {
  const virtual = ctx.derive({ data: EMPTY_OBJECT });
  const pairs = [];
  for (const child of node.children.values()) {
    const doc = dataAt(child.path, Env.of(virtual));
    if (doc !== undefined) pairs.push([child.key, doc]);
  }
  return objectOf(pairs);
}

defineHook('extent', extent);

const hasUnbound = (seg, env) => bareNames([seg]).some((name) => !env.isBound(name));

// The ground prefix of `path` before its first segment holding an unbound name, as key values, with the
// environment the prefix was read under; null when no segment is unbound or a prefix segment does not evaluate
// to exactly one value (the core's walk answers those refs).
function groundPrefix(path, env) {
  const keys = [];
  for (let i = 0; i < path.length; i += 1) {
    const seg = path[i];
    if (hasUnbound(seg, env)) return { keys, index: i, env };
    const values = [...evaluate(seg, env)];
    if (values.length !== 1) return null;
    keys.push(values[0][0]);
    env = values[0][1];
  }
  return null;
}

// Walk `path` from `index` into the materialized value `doc`: a segment with unbound names ranges over doc's
// entries and is matched against each key, so a variable binds the key and a pattern binds what it holds; a
// ground segment steps into the value as into any value.
function* walkValue(doc, path, index, env) {
  if (doc === undefined) return;
  if (index === path.length) {
    yield [doc, env];
    return;
  }
  const seg = path[index];
  if (hasUnbound(seg, env)) {
    for (const [key, value] of entriesOf(doc)) {
      for (const bound of match(seg, key, env)) {
        yield* walkValue(value, path, index + 1, bound);
      }
    }
    return;
  }
  yield* walkWithStep(doc, path, index, env, valueStep);
}

function* evalVirtualRef(ref, env, next) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) {
    yield* next();
    return;
  }
  const prefix = groundPrefix(ref.path, env);
  if (prefix === null) {
    yield* next();
    return;
  }
  const node = nodeAt(env.ctx.program.tree, prefix.keys);
  if (node === undefined || (node.rules === null && node.children.size === 0 && prefix.keys.length > 0)) {
    yield* next();
    return;
  }
  const doc = dataAt(prefix.keys, prefix.env);
  yield* walkValue(doc, ref.path, prefix.index, prefix.env);
}

intercept('node', 'Ref', evalVirtualRef);
