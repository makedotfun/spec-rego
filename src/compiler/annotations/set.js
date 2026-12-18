// OPA's AnnotationSet (v1/ast/annotations.go): the blocks of every module by rule, package and path, the redeclared
// ones refused, and the chain of a rule. A target path is `data`, the package's path and the rule's ground prefix.
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors).

import { arrayOf, objectOf } from '../../core/value.js';
import { annotationsValue } from './value.js';

const keyOf = (v) => `${typeof v}:${v?.text ?? v}`;
// Only package annotations use Path.Hash(), the sum of its segment hashes.
// Preserve multiplicity but ignore order. The tree still uses ordered segments.
const packageKey = (path) => JSON.stringify([...path].sort());
const textOf = (v) => (typeof v === 'string' ? v : v === null || typeof v === 'boolean' ? String(v) : v.text);

/** The path of the package of module `mod`: `data` and its segments, as values. */
export const packagePath = (mod) => ['data', ...mod.package.path.map((t) => t.value)];

/** The ground prefix of a rule's head: the head's name and the ground segments after it, as values. */
export function groundPrefix(rule) {
  const prefix = [rule.ref.head.name];
  for (const t of rule.ref.path) {
    if (t.kind !== 'Scalar') break;
    prefix.push(t.value);
  }
  return prefix;
}

/** The target path of a rule of module `mod`. */
export const rulePath = (mod, rule) => [...packagePath(mod), ...groundPrefix(rule)];

class PathTree {
  constructor() {
    this.value = null;
    this.children = new Map();
  }

  insert(path, value) {
    let node = this;
    for (const k of path) {
      if (!node.children.has(keyOf(k))) node.children.set(keyOf(k), new PathTree());
      node = node.children.get(keyOf(k));
    }
    node.value = value;
  }

  get(path) {
    let node = this;
    for (const k of path) {
      node = node.children.get(keyOf(k));
      if (node === undefined) return null;
    }
    return node;
  }

  ancestors(path) {
    const out = [];
    let node = this;
    for (const k of path) {
      node = node.children.get(keyOf(k));
      if (node === undefined) break;
      if (node.value !== null) out.push(node.value);
    }
    return out;
  }
}

const redeclared = (a, other) => ({ file: a.file, row: a.row, code: 'rego_type_error', message: `${a.scope} annotation redeclared: ${other.file}:${other.row}` });

/** The annotation set of `blocks` (in OPA's module order), and the errors of the blocks it refuses. */
export function buildSet(blocks, modules) {
  const byRule = new Map();
  const byPackage = new Map();
  const tree = new PathTree();
  const errors = [];
  for (const a of blocks) {
    if (a.scope === 'rule') byRule.set(a.node.rule, [...(byRule.get(a.node.rule) ?? []), a]);
    else if (a.scope === 'package') {
      const key = packageKey(a.path);
      if (byPackage.has(key)) errors.push(redeclared(a, byPackage.get(key)));
      else byPackage.set(key, a);
    } else if (a.scope === 'document') {
      const x = tree.get(a.path);
      if (x !== null && x.value !== null) errors.push(redeclared(a, x.value));
      else if (x === null) tree.insert(a.path, a);
    } else {
      const x = tree.get(a.path);
      if (x !== null && x.value !== null) errors.push(redeclared(a, x.value));
      else tree.insert(a.path, a);
    }
  }
  return { errors, set: new AnnotationSet(byRule, byPackage, tree, modules) };
}

const link = (path, a) => objectOf([['path', arrayOf(path.slice(1).map(textOf))], ...(a === null ? [] : [['annotations', annotationsValue(a)]])]);

class AnnotationSet {
  constructor(byRule, byPackage, tree, modules) {
    this.byRule = byRule;
    this.byPackage = byPackage;
    this.tree = tree;
    this.modules = modules;
  }

  /** The package-scope block of the package `path`, or undefined. */
  byPackageOf(path) {
    return this.byPackage.get(packageKey(path));
  }

  /** The document-scope block of the target `path`, as a list of none or one. */
  documentOf(path) {
    const value = this.tree.get(path)?.value ?? null;
    return value === null ? [] : [value];
  }

  /** The value `rego.metadata.rule()` gives in `rule`: its topmost rule-scoped block, else {}. */
  ruleValue(rule) {
    const [first] = this.byRule.get(rule) ?? [];
    return first === undefined ? objectOf() : annotationsValue(first);
  }

  /** The value `rego.metadata.chain()` gives in `rule`: the rule's blocks nearest first, then document, package, subpackages. */
  chainValue(rule) {
    const mod = this.modules[rule.module];
    const own = [...(this.byRule.get(rule) ?? [])].sort((a, b) => b.row - a.row);
    const path = rulePath(mod, rule);
    const links = own.length > 0 ? own.map((a) => link(path, a)) : [link(path, null)];
    const document = this.tree.get(path)?.value ?? null;
    if (document !== null) links.push(link(path, document));
    const pkgPath = packagePath(mod);
    const pkg = this.byPackageOf(pkgPath);
    if (pkg !== undefined) links.push(link(pkg.path, pkg));
    for (const a of this.tree.ancestors(pkgPath).reverse()) links.push(link(a.path, a));
    return arrayOf(links);
  }
}
