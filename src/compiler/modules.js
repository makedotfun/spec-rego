// L004-modules: Modules into a program (DESIGN.md "Compile stages", "Modules", "Rules"). The `modules` stage builds
// the rule tree in file-name order (module-10.rego before module-2.rego), resolves rule names in a package to
// their refs, and resolves each call's target (a builtin of the catalogue, or a function of the tree). A tree node
// is {key, path, children (a Map from the key as written: a number by its text, anything else by keyOf), rules}
// and a rule set {path, kind, rules, default (its first default rule)}. A rule's place is its package path plus
// its head ref's ground prefix; a package with no rules is still a node. No other compile error is raised here.

import { catalogueEntry } from '../core/catalogue.js';
import { InternalError } from '../core/errors.js';
import { RegoNumber } from '../core/number.js';
import { defineStage } from '../core/registry.js';
import { ASSIGN } from '../core/syntax.js';
import { arrayOf, keyOf, objectOf, setOf } from '../core/value.js';
import { walkAst } from '../parser/parser.js';
import { scalarOf } from '../parser/terms.js';

/** The file name of the module at `index`: modules are taken in file-name order. */
function fileName(index) {
  return `module-${index}.rego`;
}

/** The map key of the value `v`: a number by its text, anything else by keyOf. */
export function mapKey(v) {
  return v instanceof RegoNumber ? v.text : keyOf(v);
}

/** The values of the ground terms `terms`, or undefined when any is not ground. */
function constItems(terms) {
  const items = [];
  for (const item of terms) {
    const value = constValue(item);
    if (value === undefined) return undefined;
    items.push(value);
  }
  return items;
}

/** The value of the ground term `term`, or undefined when it is not ground. */
function constValue(term) {
  switch (term.kind) {
    case 'Scalar':
      return term.value;
    case 'ArrayTerm': {
      const items = constItems(term.items);
      return items === undefined ? undefined : arrayOf(items);
    }
    case 'SetTerm': {
      const items = constItems(term.items);
      return items === undefined ? undefined : setOf(items);
    }
    case 'ObjectTerm': {
      const pairs = [];
      for (const entry of term.entries) {
        const k = constValue(entry.key);
        const v = constValue(entry.value);
        if (k === undefined || v === undefined) return undefined;
        pairs.push([k, v]);
      }
      return objectOf(pairs);
    }
    default:
      return undefined;
  }
}

/** The child of `node` at the key `key`, made when it is not there. */
function childNode(node, key) {
  const map = mapKey(key);
  let child = node.children.get(map);
  if (child === undefined) {
    child = { key, path: [...node.path, key], children: new Map(), rules: null };
    node.children.set(map, child);
  }
  return child;
}

/** The nodes of `tree` along the package path of `module`, made when they are not there. */
function ensurePackage(tree, module) {
  let node = tree;
  for (const segment of module.package.path) node = childNode(node, segment.value);
}

/** The placement path of `rule`: its package path plus its head ref's ground prefix. */
function placementPath(module, rule) {
  const path = module.package.path.map((segment) => segment.value);
  path.push(rule.ref.head.name);
  for (const segment of rule.ref.path) {
    const value = constValue(segment);
    if (value === undefined) break;
    path.push(value);
  }
  return path;
}

/** Place `rule` of `module` in `tree`, making its rule set when it is not there. */
function placeRule(tree, module, rule) {
  let node = tree;
  for (const key of placementPath(module, rule)) node = childNode(node, key);
  if (node.rules === null) node.rules = { path: [...node.path], kind: rule.kind, rules: [], default: null };
  node.rules.rules.push(rule);
  if (rule.default && node.rules.default === null) node.rules.default = rule;
}

/** The rule names of each package: the dotted package path to the set of head names. */
function packageRuleNames(modules) {
  const byPackage = new Map();
  for (const module of modules) {
    const name = module.package.path.map((segment) => segment.value).join('.');
    let names = byPackage.get(name);
    if (names === undefined) {
      names = new Set();
      byPackage.set(name, names);
    }
    for (const rule of module.rules) names.add(rule.ref.head.name);
  }
  return byPackage;
}

/** The name of the builtin a Call node calls, or null when its fn is no plain name. */
function callFnName(call) {
  const fn = call.fn;
  if (fn.kind !== 'Ref' || fn.head.kind !== 'Var' || fn.path.length !== 0) return null;
  return fn.head.name;
}

/** The local variables of `rule`: its args, its head's key variables, its `:=` targets, its `some` variables, and
 * every variable a ref path segment holds. */
function collectLocals(rule) {
  const locals = new Set();
  const addVars = (term) => walkAst(term, (node) => {
    if (node.kind === 'Var') locals.add(node.name);
  });
  /** The variables a pattern term binds: a bare variable, or a variable a ref path segment holds — never a ref
   * head, and never a call's argument (those are value positions). */
  const addPatternVars = (term) => {
    if (term === null || typeof term !== 'object') return;
    if (Array.isArray(term)) {
      for (const item of term) addPatternVars(item);
      return;
    }
    if (term.kind === 'Var') {
      locals.add(term.name);
      return;
    }
    if (term.kind === 'Ref') {
      for (const segment of term.path) addPatternVars(segment);
      return;
    }
    if (term.kind === 'Call') return;
    for (const value of Object.values(term)) addPatternVars(value);
  };
  if (rule.args !== null) for (const arg of rule.args) addVars(arg);
  if (rule.ref.kind === 'Ref') for (const segment of rule.ref.path) addVars(segment);
  if (rule.kind === 'set' && rule.key !== null) addPatternVars(rule.key);
  walkAst([rule.value, rule.args, rule.key, rule.body, rule.else], (node) => {
    if (node.kind === 'Call' && callFnName(node) === ASSIGN) addVars(node.args[0]);
    if (node.kind === 'Some' && Array.isArray(node.vars)) {
      for (const v of node.vars) {
        if (typeof v === 'string') locals.add(v);
        else if (v !== null && typeof v === 'object' && v.kind === 'Var') locals.add(v.name);
      }
    }
    if (node.kind === 'Ref') for (const segment of node.path) addVars(segment);
  });
  return locals;
}

/** A ref of the rule `name` in the package at `packagePath`, with `rest` hung after it. */
function ruleRef(packagePath, name, rest, text) {
  const segments = [...packagePath.map((s) => scalarOf(s, s)), scalarOf(name, name), ...rest];
  return { kind: 'Ref', text, head: { kind: 'Var', text: 'data', name: 'data' }, path: segments };
}

/** The rewrite of one node: a bare variable or a ref head naming a rule of the package (and no local) becomes the
 * ref of that rule; anything else is left for the walk. */
function rewriteRefs(node, locals, packagePath, ruleNames) {
  if (node.kind === 'Var') {
    const name = node.name;
    if (name === 'data' || name === 'input' || locals.has(name) || !ruleNames.has(name)) return undefined;
    return ruleRef(packagePath, name, [], node.text);
  }
  if (node.kind === 'Ref' && node.head.kind === 'Var') {
    const name = node.head.name;
    if (name === 'data' || name === 'input' || locals.has(name) || !ruleNames.has(name)) return undefined;
    return ruleRef(packagePath, name, node.path, node.text);
  }
  return undefined;
}

/** Rewrite `node` in place, replacing every node `fn` returns a replacement for, and return it. */
function rewrite(node, fn) {
  if (node === null || typeof node !== 'object') return node;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) node[i] = rewrite(node[i], fn);
    return node;
  }
  const replaced = fn(node);
  const target = replaced === undefined ? node : replaced;
  for (const key of Object.keys(target)) {
    const value = target[key];
    if (value !== null && typeof value === 'object') target[key] = rewrite(value, fn);
  }
  return target;
}

/** Resolve the target of the call `call`: a builtin of the catalogue, or a function of the tree. */
function resolveCall(call, packagePath, inQuery) {
  const fn = call.fn;
  if (fn.kind !== 'Ref' || fn.head.kind !== 'Var') {
    call.target = null;
    return;
  }
  const headName = fn.head.name;
  if (headName === 'data') {
    const path = [];
    for (const segment of fn.path) {
      if (segment.kind !== 'Scalar') {
        call.target = null;
        return;
      }
      path.push(segment.value);
    }
    call.target = { kind: 'function', path };
    return;
  }
  if (headName === 'input') {
    call.target = null;
    return;
  }
  const parts = [headName];
  let allScalar = true;
  for (const segment of fn.path) {
    if (segment.kind !== 'Scalar') {
      allScalar = false;
      break;
    }
    parts.push(segment.value);
  }
  if (allScalar && catalogueEntry(parts.join('.')) !== undefined) {
    call.target = { kind: 'builtin', name: parts.join('.') };
    return;
  }
  if (inQuery) {
    call.target = null;
    return;
  }
  call.target = { kind: 'function', path: [...packagePath, ...parts] };
}

/** Resolve the rule names and call targets of `rule` in the package at `packagePath`. */
function resolveRule(rule, packagePath, ruleNames) {
  const locals = collectLocals(rule);
  const fn = (node) => rewriteRefs(node, locals, packagePath, ruleNames);
  if (rule.value !== null) rule.value = rewrite(rule.value, fn);
  if (rule.args !== null) rule.args = rewrite(rule.args, fn);
  if (rule.key !== null && rule.kind === 'set') rule.key = rewrite(rule.key, fn);
  if (rule.body.length > 0) rule.body = rewrite(rule.body, fn);
  if (rule.else !== null) resolveRule(rule.else, packagePath, ruleNames);
  walkAst([rule.ref, rule.value, rule.args, rule.key, rule.body, rule.else], (node) => {
    if (node.kind === 'Call') resolveCall(node, packagePath, false);
  });
}

/** treeNodeAt(tree, path): the rule tree node at `path` (an array of key values), or undefined. */
export function treeNodeAt(tree, path) {
  let node = tree;
  for (const key of path) {
    node = node.children.get(mapKey(key));
    if (node === undefined) return undefined;
  }
  return node;
}

/** The `modules` stage: the rule tree, resolved rule names, resolved call targets. */
function stageModules(program) {
  const modules = program.modules;
  const tree = { key: null, path: [], children: new Map(), rules: null };
  program.tree = tree;
  const order = modules.map((_, i) => i).sort((a, b) => (fileName(a) < fileName(b) ? -1 : fileName(a) > fileName(b) ? 1 : 0));
  for (const i of order) {
    const module = modules[i];
    ensurePackage(tree, module);
    for (const rule of module.rules) placeRule(tree, module, rule);
  }
  const ruleNames = packageRuleNames(modules);
  for (const module of modules) {
    const packagePath = module.package.path.map((segment) => segment.value);
    const names = ruleNames.get(packagePath.join('.'));
    if (names === undefined) throw new InternalError(`no rule names for package ${packagePath.join('.')}`);
    for (const rule of module.rules) resolveRule(rule, packagePath, names);
  }
  walkAst(program.query, (node) => {
    if (node.kind === 'Call') resolveCall(node, [], true);
  });
}

defineStage('modules', stageModules);
