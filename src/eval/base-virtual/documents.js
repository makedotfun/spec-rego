// The document above every rule: what the rules under a node of the tree give, over the base document of its path.

import { Env } from '../../core/env.js';
import { evaluate } from '../../core/eval.js';
import { equal, isObject, objectOf } from '../../core/value.js';

/** The key of the root document OPA keeps for itself: `data` as a whole never shows it, a ref that names it does. */
const SYSTEM = 'system';

/** The base document `data` as a ref to all of it, or a variable over its keys, reads it. */
export function shownRoot(data) {
  if (!isObject(data) || data.get(SYSTEM) === undefined) return data;
  return objectOf(data.entries().filter(([key]) => !equal(key, SYSTEM)));
}

// Two documents of one path, merged where both are objects; else the base document's stands.
function merged(base, virtual) {
  if (!isObject(base) || !isObject(virtual)) return base;
  const pairs = [...virtual.entries()];
  for (const [key, value] of base.entries()) {
    const other = virtual.get(key);
    pairs.push([key, other === undefined ? value : merged(value, other)]);
  }
  return objectOf(pairs);
}

const refs = new WeakMap();

// The ref to the rules at `node`, the same one each time: every leaf that owns a form of rule answers for its own.
function refTo(node) {
  if (!refs.has(node)) {
    const path = node.rules.path.map((value) => ({ kind: 'Scalar', value, text: '' }));
    refs.set(node, { kind: 'Ref', head: { kind: 'Var', name: 'data', text: 'data' }, path, text: '' });
  }
  return refs.get(node);
}

// What the rules at `node` give, or undefined: nothing where no rule holds, nor for a function.
function ruleDocument(node, ctx) {
  if (node.rules.kind === 'function') return undefined;
  for (const [value] of evaluate(refTo(node), Env.of(ctx))) return value;
  return undefined;
}

// The object of what the rules under `node` give; a package with none that holds is an empty object all the same.
function virtualDocument(node, ctx) {
  const pairs = [];
  for (const child of node.children.values()) {
    const value = child.rules === null ? virtualDocument(child, ctx) : ruleDocument(child, ctx);
    if (value !== undefined) pairs.push([child.key, value]);
  }
  return objectOf(pairs);
}

/** The document at `node`, a node of the rule tree with no rule of its own, over the base document `base` (or none). */
export function mergedWith(base, node, ctx) {
  const virtual = virtualDocument(node, ctx);
  return base === undefined ? virtual : merged(base, virtual);
}
