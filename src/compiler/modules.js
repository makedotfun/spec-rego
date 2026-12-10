// L004-modules: Modules into a program: packages, the rule tree, rule names resolved to their refs, calls resolved to
// builtins and functions. Its row is in DESIGN.md "Leaves".

import { RegoNumber } from '../core/number.js';
import { keyOf, compareStrings } from '../core/value.js';
import { catalogueEntry } from '../core/catalogue.js';
import { defineStage } from '../core/registry.js';

export const treeKey = (key) => key instanceof RegoNumber ? `number:${key.text}` : keyOf(key);
const newNode = (key, path) => ({ key, path, children: new Map(), rules: null });

function ensure(tree, path) {
  let node = tree;
  for (const key of path) {
    const id = treeKey(key);
    if (!node.children.has(id)) node.children.set(id, newNode(key, [...node.path, key]));
    node = node.children.get(id);
  }
  return node;
}

function headPath(rule) {
  const path = [rule.ref.head.name];
  for (const segment of rule.ref.path) {
    if (segment.kind !== 'Scalar') break;
    path.push(segment.value);
  }
  return path;
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const item of node) walk(item, visit); return; }
  if (node.kind) visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (!['target', 'package'].includes(key)) walk(value, visit);
  }
}

function resolve(nodes, pkg, tree) {
  walk(nodes, (node) => {
    if (node.kind === 'Ref' && node.head.kind === 'Var' && treeNodeAt(tree, [...pkg, node.head.name])) {
      node.path.unshift(...[...pkg, node.head.name].map((value) => ({ kind: 'Scalar', value, text: '' })));
      node.head = { kind: 'Var', name: 'data', text: 'data' };
    }
    if (node.kind === 'Var' && treeNodeAt(tree, [...pkg, node.name])) {
      const name = node.name;
      delete node.name;
      Object.assign(node, { kind: 'Ref', head: { kind: 'Var', name: 'data', text: 'data' },
        path: [...pkg, name].map((value) => ({ kind: 'Scalar', value, text: '' })) });
    }
    if (node.kind !== 'Call') return;
    const fn = node.fn;
    const name = [fn.head.name, ...fn.path.map((x) => x.value)].join('.');
    if (catalogueEntry(name)) node.target = { kind: 'builtin', name };
    else {
      const path = fn.head.name === 'data' ? fn.path.map((x) => x.value) : [...pkg, fn.head.name, ...fn.path.map((x) => x.value)];
      if (treeNodeAt(tree, path)?.rules?.kind === 'function') node.target = { kind: 'function', path };
    }
  });
}

function modulesStage(program) {
  const tree = newNode(null, []);
  const ordered = program.modules.map((item, index) => ({ item, file: `module-${index}.rego` }))
    .sort((a, b) => compareStrings(a.file, b.file));
  for (const { item } of ordered) {
    const pkg = item.package.path.map((x) => x.value);
    ensure(tree, pkg);
    for (const rule of item.rules) {
      const node = ensure(tree, [...pkg, ...headPath(rule)]);
      node.rules ??= { path: node.path, kind: rule.kind, rules: [], default: null };
      if (rule.default) node.rules.default = rule;
      else node.rules.rules.push(rule);
    }
  }
  program.tree = tree;
  for (const item of program.modules) {
    const pkg = item.package.path.map((x) => x.value);
    for (const rule of item.rules) resolve([rule.args, rule.key, rule.value, rule.body, rule.else], pkg, tree);
  }
  resolve(program.query, [], tree);
}

defineStage('modules', modulesStage);

// treeNodeAt(tree, path): the rule tree node at `path` (an array of key values), or undefined.
export function treeNodeAt(tree, path) {
  let node = tree;
  for (const key of path) node = node?.children.get(treeKey(key));
  return node;
}
