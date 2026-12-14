// The object type of a program-tree node for L035-type-check: a package node is an open object
// with a static field per rule set and sub-package directly under it, plus a dynamic part, because
// a package is open — any other key is a value of type `any`. A rule-set prefix (the head of a
// partial-object/array rule, whose children are its keys) is a purely dynamic object instead
// (OPA probes p2/p9/p19: `q["k"] := 1` makes `q` a dynamic object, so `f(q)` fits an
// `{"a": number}` parameter).

import { typeName } from '../../core/value.js';
import { ANY, closeType, unionOf } from './ty.js';
import { ruleSetType } from './term-helpers.js';

/** Whether the tree node is a package node (its path is a prefix of some module's package path),
 *  as opposed to a rule-set prefix (the head of a partial-object/array rule, whose children are
 *  its keys). */
function isPackageNode(node, ctx) {
  const modules = ctx.program?.modules ?? [];
  const path = node.path ?? [];
  for (const mod of modules) {
    const pkgPath = mod.package?.path?.map((s) => s.value) ?? [];
    if (path.length > pkgPath.length) continue;
    let isPrefix = true;
    for (let i = 0; i < path.length; i += 1) {
      if (path[i] !== pkgPath[i]) { isPrefix = false; break; }
    }
    if (isPrefix) return true;
  }
  return false;
}

/** The object type of a tree node: a package node's static fields plus a dynamic part, or a
 *  rule-set prefix node's purely dynamic object. A visiting set breaks the cycle when a rule's
 *  value is a package object. */
export function packageType(node, ctx, visiting = new Set()) {
  if (visiting.has(node)) return { kind: 'object', static: null, dynamic: { key: ANY, value: ANY } };
  if (!isPackageNode(node, ctx) && node.children.size > 0) {
    // A rule-set prefix: a purely dynamic object whose key type is the union of its children's
    // key types and whose value type is the union of its children's types (a nested prefix
    // recurses). It is not a package, so it has no static fields.
    visiting.add(node);
    const keyTypes = [];
    const valueTypes = [];
    for (const child of node.children.values()) {
      keyTypes.push({ kind: typeName(child.key) });
      valueTypes.push(child.rules ? ruleSetType(child, ctx) : packageType(child, ctx, visiting));
    }
    visiting.delete(node);
    return {
      kind: 'object',
      static: null,
      dynamic: { key: closeType(unionOf(keyTypes)), value: closeType(unionOf(valueTypes)) },
    };
  }
  visiting.add(node);
  const fields = [];
  for (const child of node.children.values()) {
    if (child.rules) fields.push({ key: child.key, value: ruleSetType(child, ctx) });
    else fields.push({ key: child.key, value: packageType(child, ctx, visiting) });
  }
  visiting.delete(node);
  // A package is an open object: any key is a value of type `any`. The `open` flag marks it, so
  // a ground reference into it is valid while a ground reference into an object literal's dynamic
  // part is not (OPA probes p4/p6/p7/p34).
  return { kind: 'object', static: fields, dynamic: { key: ANY, value: ANY }, open: true };
}
