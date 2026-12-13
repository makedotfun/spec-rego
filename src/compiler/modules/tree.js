// The rule tree (L004-modules). program.tree is the node of `data`: a node
// is {key, path, children, rules}; `key` the Rego value of its segment (null
// at the root), `path` the keys from the root, `children` a Map from the key
// as written to child nodes (a number by its text, so p[1] is found by
// data.test.p[1] and not by data.test.p[1.0]; any other key by keyOf), and
// `rules` the node's rule set or null. Modules are taken in file-name order
// (module-10.rego before module-2.rego): that order decides which definition
// comes first. A rule's place is its package's path followed by its head
// ref's ground prefix. A package with no rules is still a node.

import { CODES } from '../../core/errors.js';
import { isNumber, keyOf } from '../../core/value.js';

/** The Map key of a tree child key: a number by its text, any other by keyOf. */
export function mapKey(value) {
  return isNumber(value) ? value.text : keyOf(value);
}

/** The ground prefix keys of a ref: the head name, then Scalar path values up to the first non-ground segment. */
export function groundPrefix(ref) {
  if (ref.kind !== 'Ref' || ref.head.kind !== 'Var') return [];
  const keys = [ref.head.name];
  for (const segment of ref.path) {
    if (segment.kind !== 'Scalar') break;
    keys.push(segment.value);
  }
  return keys;
}

/** The node at `path` (an array of keys) under `tree`, or undefined. */
export function treeNodeAt(tree, path) {
  let node = tree;
  for (const key of path) {
    node = node.children.get(mapKey(key));
    if (node === undefined) return undefined;
  }
  return node;
}

/** A fresh tree node. */
function newNode(key, path) {
  return { key, path, children: new Map(), rules: null };
}

/** The child node of `node` for `key`, made when absent. */
function childNode(node, key) {
  const found = node.children.get(mapKey(key));
  if (found !== undefined) return found;
  const child = newNode(key, [...node.path, key]);
  node.children.set(mapKey(key), child);
  return child;
}

/** The module indices in file-name order (module-10.rego before module-2.rego). */
export function moduleOrder(modules) {
  return modules.map((_, i) => i).sort((a, b) => {
    const fa = `module-${a}.rego`;
    const fb = `module-${b}.rego`;
    return fa < fb ? -1 : fa > fb ? 1 : 0;
  });
}

/** The data/input names an argument pattern binds, in source order (a Ref head binds nothing). */
function argShadowNames(term, names) {
  switch (term.kind) {
    case 'Var':
      if (term.name === 'data' || term.name === 'input') names.push(term.name);
      break;
    case 'Ref':
      for (const segment of term.path) argShadowNames(segment, names);
      break;
    case 'Call':
      for (const arg of term.args) argShadowNames(arg, names);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) argShadowNames(item, names);
      break;
    case 'ObjectTerm':
      for (const [key, value] of term.entries) {
        argShadowNames(key, names);
        argShadowNames(value, names);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
      argShadowNames(term.term, names);
      break;
    case 'ObjectCompr':
      argShadowNames(term.key, names);
      argShadowNames(term.value, names);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') argShadowNames(part, names);
      break;
    default:
      break;
  }
  return names;
}

/** Whether a call is an assignment, by its infix or by the name `assign`. */
function isAssignCall(term) {
  if (term.kind !== 'Call' || term.args.length === 0) return false;
  if (term.infix === ':=') return true;
  return term.fn.kind === 'Ref' && term.fn.head.kind === 'Var' && term.fn.head.name === 'assign' && term.fn.path.length === 0;
}

/** The data/input names a body assigns to as bare variables, in source order. */
function bodyShadowNames(body, names) {
  for (const literal of body) {
    if (literal.kind === 'Expr' && isAssignCall(literal.term)) {
      const target = literal.term.args[0];
      if (target.kind === 'Var' && (target.name === 'data' || target.name === 'input')) names.push(target.name);
    } else if (literal.kind === 'And' || literal.kind === 'Or') {
      bodyShadowNames(literal.left, names);
      bodyShadowNames(literal.right, names);
    } else if (literal.kind === 'Every') {
      bodyShadowNames(literal.body, names);
    }
  }
  return names;
}

/** The shadow errors of the modules' rules: args, assigned variables, then a rule named data or input. */
export function shadowErrors(modules) {
  const errors = [];
  const add = (kind, name) => {
    const what = kind === 'args' ? 'args' : kind === 'variables' ? 'variables' : 'rules';
    const advice = kind === 'rules' ? 'use a different rule name' : 'use a different variable name';
    errors.push({ code: CODES.compile, message: `${what} must not shadow ${name} (${advice})` });
  };
  for (const mod of modules) {
    for (const rule of mod.rules) {
      if (rule.args !== null) {
        for (const arg of rule.args) for (const name of argShadowNames(arg, [])) add('args', name);
      }
      for (const name of bodyShadowNames(rule.body, [])) add('variables', name);
      for (let next = rule.else; next !== null; next = next.else) {
        for (const name of bodyShadowNames(next.body, [])) add('variables', name);
      }
      const name = rule.ref.head.name;
      if (name === 'data' || name === 'input') add('rules', name);
    }
  }
  return errors;
}

/** The place of a rule: its package's keys, then its head ref's ground prefix. */
function rulePlace(rule, pkgKeys) {
  return [...pkgKeys, ...groundPrefix(rule.ref)];
}

/** Places one rule in the tree, making its rule set when absent. */
function placeRule(root, rule, pkgKeys) {
  const place = rulePlace(rule, pkgKeys);
  let node = root;
  for (const key of place) node = childNode(node, key);
  if (node.rules === null) node.rules = { path: place, kind: rule.kind, rules: [], default: null };
  node.rules.rules.push(rule);
  if (rule.default && node.rules.default === null) node.rules.default = rule;
}

/** The tree of `modules`: every package a node, every rule in its rule set. */
export function buildTree(modules) {
  const root = newNode(null, []);
  for (const i of moduleOrder(modules)) {
    const mod = modules[i];
    const pkgKeys = groundPrefix(mod.package);
    let node = root;
    for (const key of pkgKeys) node = childNode(node, key);
    for (const rule of mod.rules) placeRule(root, rule, pkgKeys);
  }
  return root;
}
