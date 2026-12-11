// L004-modules: Modules into a program: packages, the rule tree, rule names resolved to their refs, calls resolved to
// builtins and functions, the module-level compile errors. Its row is in DESIGN.md "Leaves".
//
// The rule tree: `program.tree` is the node of `data`, a node `{key, path, children, rules}`. A package with no rules
// is still a node. A rule's place is its package's path followed by its head ref's ground prefix. Modules are taken
// in file-name order (`module-10.rego` before `module-2.rego`, as OPA sorts them): that order decides which
// definition comes first. A call's `target` is resolved to a builtin of the catalogue, or to a function of the tree;
// anything else stays `null` (an undefined function is the type checker's error, L035, not this stage's).

import { catalogueEntry } from '../core/catalogue.js';
import { defineStage } from '../core/registry.js';
import { isNumber, keyOf } from '../core/value.js';
import { isGround } from '../parser/term.js';

/** The file name of the module at `index` (`module-<index>.rego`), which decides the modules' order. */
function fileName(index) {
  return `module-${index}.rego`;
}

/** The child-map key of a segment value: a number by its text, any other key by keyOf. */
export function childKey(value) {
  if (isNumber(value)) return value.text;
  return keyOf(value);
}

/** A fresh tree node: `key` the Rego value of its segment (`null` at the root), `path` the keys from the root. */
function newNode(key, path) {
  return { key, path, children: new Map(), rules: null };
}

/** The child of `node` at the segment value `value`, creating it when there is none. */
function childAt(node, value) {
  const key = childKey(value);
  let child = node.children.get(key);
  if (child === undefined) {
    child = newNode(value, [...node.path, value]);
    node.children.set(key, child);
  }
  return child;
}

/** The node at `path` (an array of key values) under `node`, creating the nodes along the way. */
function nodeAt(node, path) {
  let cur = node;
  for (const seg of path) cur = childAt(cur, seg);
  return cur;
}

// treeNodeAt(tree, path): the rule tree node at `path` (an array of key values), or undefined.
export function treeNodeAt(tree, path) {
  let cur = tree;
  for (const seg of path) {
    if (cur === undefined) return undefined;
    cur = cur.children.get(childKey(seg));
  }
  return cur;
}

/** The ground prefix of a head ref: its head var's name, then its leading ground segments (a variable ends it). */
function groundPrefix(ref) {
  const prefix = [ref.head.name];
  for (const seg of ref.path) {
    if (!isGround(seg)) break;
    prefix.push(seg.value);
  }
  return prefix;
}

/** The dotted name of a call's fn ref (its segments joined by `.`), or null when it is not a plain ref. */
function dottedName(fn) {
  if (fn.kind === 'Var') return fn.name;
  if (fn.kind !== 'Ref') return null;
  const parts = [fn.head.name];
  for (const seg of fn.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  return parts.join('.');
}

/** The path (an array of key values) a call's fn ref names in the tree, or null when it names none. */
function functionPath(fn, pkgPath) {
  if (fn.kind === 'Var') {
    if (fn.name === 'data' || fn.name === 'input') return null;
    return [...pkgPath, fn.name];
  }
  if (fn.kind !== 'Ref') return null;
  if (fn.head.name === 'data') return fn.path.map((seg) => seg.value);
  if (fn.head.name === 'input') return null;
  return [...pkgPath, fn.head.name, ...fn.path.map((seg) => seg.value)];
}

/** Resolve one call's `target`: a builtin of the catalogue, or a function of the tree. */
function resolveCall(call, tree, pkgPath) {
  const name = dottedName(call.fn);
  if (name !== null && catalogueEntry(name) !== undefined) {
    call.target = { kind: 'builtin', name };
    return;
  }
  const path = functionPath(call.fn, pkgPath);
  if (path !== null) {
    const node = treeNodeAt(tree, path);
    if (node !== undefined && node.rules !== null && node.rules.kind === 'function') {
      call.target = { kind: 'function', path };
    }
  }
}

/** Walk a term, resolving every call it holds. */
function resolveTerm(term, tree, pkgPath) {
  if (term === null || typeof term !== 'object') return;
  if (term.kind === 'Call') {
    resolveCall(term, tree, pkgPath);
    for (const arg of term.args) resolveTerm(arg, tree, pkgPath);
    return;
  }
  if (term.kind === 'Ref') {
    for (const seg of term.path) resolveTerm(seg, tree, pkgPath);
    return;
  }
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) resolveTerm(item, tree, pkgPath);
    return;
  }
  if (term.kind === 'ObjectTerm') {
    for (const [k, v] of term.entries) {
      resolveTerm(k, tree, pkgPath);
      resolveTerm(v, tree, pkgPath);
    }
  }
}

/** Walk a literal, resolving every call it holds. */
function resolveLiteral(literal, tree, pkgPath) {
  if (literal.kind === 'Expr') resolveTerm(literal.term, tree, pkgPath);
  if (literal.kind === 'SomeIn') {
    resolveTerm(literal.domain, tree, pkgPath);
  }
  if (literal.kind === 'Every') {
    resolveTerm(literal.domain, tree, pkgPath);
    for (const l of literal.body) resolveLiteral(l, tree, pkgPath);
  }
  if (literal.kind === 'And' || literal.kind === 'Or') {
    resolveLiteral(literal.left, tree, pkgPath);
    resolveLiteral(literal.right, tree, pkgPath);
  }
  for (const w of literal.with || []) {
    resolveTerm(w.target, tree, pkgPath);
    resolveTerm(w.value, tree, pkgPath);
  }
}

/** The `modules` stage: build the rule tree from the program's modules, then resolve the calls' targets. */
function modulesStage(program) {
  const { modules, query } = program;
  const tree = newNode(null, []);
  program.tree = tree;
  const order = modules.map((m, i) => i).sort((a, b) => (fileName(a) < fileName(b) ? -1 : fileName(a) > fileName(b) ? 1 : 0));
  for (const i of order) {
    const mod = modules[i];
    const pkgPath = mod.package.path.map((seg) => seg.value);
    nodeAt(tree, pkgPath);
    for (const rule of mod.rules) {
      const place = [...pkgPath, ...groundPrefix(rule.ref)];
      const node = nodeAt(tree, place);
      if (node.rules === null) node.rules = { path: place, kind: rule.kind, rules: [], default: null };
      if (rule.default) node.rules.default = rule;
      else node.rules.rules.push(rule);
    }
  }
  for (const i of order) {
    const mod = modules[i];
    const pkgPath = mod.package.path.map((seg) => seg.value);
    for (const rule of mod.rules) {
      if (rule.value !== null) resolveTerm(rule.value, tree, pkgPath);
      if (rule.key !== null) resolveTerm(rule.key, tree, pkgPath);
      for (const arg of rule.args || []) resolveTerm(arg, tree, pkgPath);
      for (const lit of rule.body) resolveLiteral(lit, tree, pkgPath);
      let el = rule.else;
      while (el !== null) {
        if (el.value !== null) resolveTerm(el.value, tree, pkgPath);
        for (const lit of el.body) resolveLiteral(lit, tree, pkgPath);
        el = el.else;
      }
    }
  }
  for (const lit of query) resolveLiteral(lit, tree, []);
}

defineStage('modules', modulesStage);
