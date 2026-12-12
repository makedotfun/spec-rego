// L019-virtual-docs: the extent hook (DESIGN.md "Documents"): a tree node holding no rules, read as a whole or
// under a non-ground segment, is the object of every child's value. A child whose value is undefined (a complete
// rule no definition defines, a function) is absent; a child package is present even when all its rules are
// undefined, as the empty object its own extent gives. Cached in ctx.cache under the node.

import { defineHook, ruleOf } from '../core/registry.js';
import { objectOf } from '../core/value.js';

// The value of a child node with no base document under it: its rule set's value (an object rule set's value
// carrying its children's values too), or a package's extent.
function childValue(node, ctx) {
  if (node.rules === null) return extent(node, ctx);
  if (node.rules.kind === 'function') return undefined;
  const entry = ruleOf(node.rules.kind);
  const value = typeof entry === 'function' ? entry(node.rules, ctx) : entry.value(node.rules, ctx);
  if (node.rules.kind !== 'object' || node.children.size === 0 || value === undefined) return value;
  const pairs = [...value.entries()];
  for (const child of node.children.values()) {
    const childVal = childValue(child, ctx);
    if (childVal !== undefined) pairs.push([child.key, childVal]);
  }
  return objectOf(pairs);
}

function extent(node, ctx) {
  if (ctx.cache.has(node)) return ctx.cache.get(node);
  const pairs = [];
  for (const child of node.children.values()) {
    const value = childValue(child, ctx);
    if (value !== undefined) pairs.push([child.key, value]);
  }
  const value = objectOf(pairs);
  ctx.cache.set(node, value);
  return value;
}

defineHook('extent', extent);
