// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs
// over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// The extent of a rule-tree node is an object of every child's document: a child holding rules contributes its
// rule set's value (a function contributes nothing, an undefined complete rule is absent, an empty partial set or
// object is present as [] or {}), and a child holding no rules contributes its own extent, {} for an empty
// package. The base document is not part of an extent; merging it under the virtual document is L020's hook.
//
// A ref segment that is an unbound variable (or a pattern with unbound names) over a virtual node ranges over
// the keys of that node's document, nested packages included: data.a[x].p binds x to each child package of a
// in turn. The evaluation core's reduced walk only iterates the base document there, so this leaf intercepts
// data refs whose first unbound segment sits at or below a rule-tree node: it takes the document at the ground
// prefix before that segment (rules, extents and the base document as the core merges them) and walks the rest
// of the ref into that value, binding the variable to each key. Ground refs, and refs whose unbound segment
// sits in the base document alone, are left to the core.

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

// The ground prefix of `path` before its first segment with an unbound name, as key values, or null when a
// segment before it does not evaluate to exactly the keys walked (the core then answers), or when no segment
// is unbound. `env` is the environment the prefix was read under.
function groundPrefix(path, env) {
  const keys = [];
  for (let i = 0; i < path.length; i += 1) {
    const seg = path[i];
    if (bareNames([seg]).some((name) => !env.isBound(name))) return { keys, index: i, env };
    const values = [...evaluate(seg, env)];
    if (values.length !== 1) return null;
    keys.push(values[0][0]);
    env = values[0][1];
  }
  return null;
}

// Walk `path` from `index` into the value `doc`: an unbound segment ranges over doc's keys, matched against
// the segment so a pattern binds what it holds; any other segment steps by value.
function* walkValue(doc, path, index, env) {
  if (index === path.length) {
    if (doc !== undefined) yield [doc, env];
    return;
  }
  const seg = path[index];
  if (bareNames([seg]).some((name) => !env.isBound(name))) {
    for (const [key, value] of entriesOf(doc)) {
      for (const bound of match(seg, key, env)) yield* walkValue(value, path, index + 1, bound);
    }
    return;
  }
  yield* walkWithStep(doc, path, index, env, valueStep);
}

function* evalVirtualRef(ref, env, next) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return yield* next();
  const prefix = groundPrefix(ref.path, env);
  if (prefix === null) return yield* next();
  const node = nodeAt(env.ctx.program.tree, prefix.keys);
  if (node === undefined || (node.rules === null && node.children.size === 0 && prefix.keys.length > 0)) {
    return yield* next();
  }
  const doc = dataAt(prefix.keys, prefix.env);
  yield* walkValue(doc, ref.path, prefix.index, prefix.env);
}

intercept('node', 'Ref', evalVirtualRef);
