// OPA treats extra call arguments beyond a rule's arity as output patterns in its safety pass. When this pipeline's
// safety check reports a variable unsafe only because it is such an output pattern, the recursion stage's own
// ordering (and later stages) decide the program as OPA does.

import { walk } from '../../core/ast-walk.js';
import { nodeAt } from '../../core/rule-tree.js';

const UNSAFE = /^var (.+?) is unsafe(?: \(hint:.*\))?$/;

const CLOSURES = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

function collectVars(term, out) {
  if (term === null || term === undefined || typeof term !== 'object') return;
  if (term.kind === 'Var') {
    if (term.name !== '_' && !term.name.startsWith('_$')) out.add(term.name);
    return;
  }
  if (term.kind === 'Ref') {
    for (const seg of term.path) collectVars(seg, out);
    return;
  }
  if (CLOSURES.has(term.kind) || term.kind === 'SetTerm') return;
  if (term.kind === 'ObjectTerm') {
    for (const [, value] of term.entries) collectVars(value, out);
    return;
  }
  if (term.kind === 'Call') {
    collectVars(term.fn, out);
    for (const arg of term.args) collectVars(arg, out);
    return;
  }
  for (const [key, value] of Object.entries(term)) {
    if (key === 'target' || key === 'kind' || key === 'text') continue;
    if (Array.isArray(value)) value.forEach((item) => collectVars(item, out));
    else collectVars(value, out);
  }
}

function addVars(term, out) {
  collectVars(term, out);
}

function rootSafe(mods) {
  for (const mod of mods ?? []) {
    const vars = new Set();
    collectVars(mod.target, vars);
    collectVars(mod.value, vars);
    for (const name of vars) if (name !== 'input' && name !== 'data') return false;
  }
  return true;
}

function fnPath(fn) {
  if (fn?.kind !== 'Ref' || fn.head?.kind !== 'Var' || fn.head.name !== 'data') return null;
  if (!fn.path.every((seg) => seg.kind === 'Scalar')) return null;
  return fn.path.map((seg) => seg.value);
}

function arityOf(tree, path) {
  const rules = nodeAt(tree, path)?.rules;
  if (rules === null || rules === undefined) return null;
  const first = rules.rules?.[0] ?? rules.default;
  return first?.args?.length ?? 0;
}

function collectCalls(term, tree, out) {
  walk([term], (node) => {
    if (node.kind !== 'Call' || !Array.isArray(node.args)) return true;
    const path = fnPath(node.fn);
    if (path === null) return true;
    const arity = arityOf(tree, path);
    if (arity === null || node.args.length <= arity) return true;
    for (const arg of node.args.slice(arity)) addVars(arg, out);
    return true;
  });
}

function collectBody(body, tree, out) {
  for (const lit of body ?? []) {
    if (lit.negated) continue;
    if (lit.kind === 'Expr') {
      if (rootSafe(lit.with)) collectCalls(lit.term, tree, out);
    } else if (lit.kind === 'SomeIn') {
      collectCalls(lit.domain, tree, out);
    } else if (lit.kind === 'Every') {
      collectCalls(lit.domain, tree, out);
      collectBody(lit.body, tree, out);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      collectBody(lit.left, tree, out);
      collectBody(lit.right, tree, out);
    }
  }
}

function safeOutputs(modules, tree) {
  const out = new Set();
  for (const module of modules) {
    for (const rule of module.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) collectBody(link.body, tree, out);
    }
  }
  return out;
}

/** Whether every unsafe-variable error only names an output pattern of a call to an existing rule. */
export function explainedByRuleCall(program, error) {
  if (error?.code !== 'rego_unsafe_var_error') return false;
  const errors = error.errors ?? [error];
  if (errors.length === 0) return false;
  const names = errors.map((e) => e.message.match(UNSAFE)?.[1]);
  if (names.some((name) => name === undefined)) return false;
  const outputs = safeOutputs(program.modules, program.tree);
  return names.every((name) => outputs.has(name));
}
