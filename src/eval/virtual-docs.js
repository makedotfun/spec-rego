// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs
// over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents"). The extent hook: the document of a
// rule-tree node, an object of every child's document — a child's rule set evaluated (a function rule set is
// no value, so it is left out), a child with no rules contributing its own extent, a child whose rules are
// undefined left out. The evaluation core reads the extent through this hook (src/eval/eval/lookup.js), so a
// ref that stops above rules, or whose next segment is an unbound variable, walks the package as an object;
// a variable segment over nested packages iterates each sub-package's document, merged over the base
// document where one is there (the merge itself is L020-base-virtual's hook, already landed in
// src/eval/eval/rules.js as mergeDocs).

import { defineHook } from '../core/registry.js';
import { objectOf } from '../core/value.js';
import { nodeDocument } from './eval/rules.js';

/** The extent of a rule-tree node: an object of every child's document. */
export function extent(node, ctx) {
  const pairs = [];
  for (const child of node.children.values()) {
    const v = nodeDocument(child, ctx);
    if (v !== undefined) pairs.push([child.key, v]);
  }
  return objectOf(pairs);
}

defineHook('extent', extent);
