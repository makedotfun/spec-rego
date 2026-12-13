// L035-type-check: the `functions` compile stage. A call whose target no builtin or rule
// defines is an undefined function; a called rule is an arity error, as OPA reports both.

import { CODES, RegoError } from '../../core/errors.js';
import { compareStrings, isNumber, keyOf } from '../../core/value.js';

const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));

export function orderedModules(program) {
  return program.modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

export function dottedName(ref) {
  if (ref.kind !== 'Ref' || ref.head.kind !== 'Var') return null;
  const parts = [ref.head.name];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  return parts.join('.');
}

export function walkCalls(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (node.kind === 'Call') visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) for (const item of value) walkCalls(item, visit);
    else if (value !== null && typeof value === 'object' && value.kind !== undefined) walkCalls(value, visit);
  }
}

/** The `functions` stage: a call whose target no builtin or rule defines is a type error. */
export function ruleAt(tree, dotted) {
  if (tree === null || tree === undefined || !dotted.startsWith('data.')) return null;
  let node = tree;
  for (const seg of dotted.slice(5).split('.')) {
    node = node?.children.get(segKey(seg));
    if (!node) return null;
  }
  return node.rules;
}

export function checkFunctions(program) {
  const errors = [];
  const locals = new Set();
  const collectLocals = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.kind === 'Call' && node.target?.name === 'assign') {
      walkCalls(node.args[0], () => {});
      const vars = [];
      const grab = (t) => {
        if (t?.kind === 'Var') vars.push(t.name);
        else if (t?.kind === 'ArrayTerm' || t?.kind === 'SetTerm') t.items.forEach(grab);
        else if (t?.kind === 'ObjectTerm') t.entries.forEach(([, val]) => grab(val));
      };
      grab(node.args[0]);
      for (const name of vars) locals.add(name);
    }
    if (node.kind === 'Some') for (const v of node.vars) locals.add(v.name);
    if (node.kind === 'SomeIn' || node.kind === 'Every') {
      for (const t of [node.key, node.value]) if (t?.kind === 'Var') locals.add(t.name);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) for (const item of value) collectLocals(item);
      else if (value !== null && typeof value === 'object' && value.kind !== undefined) collectLocals(value);
    }
  };
  for (const mod of orderedModules(program)) {
    for (const rule of mod.rules) {
      const grabArg = (t) => {
        if (t?.kind === 'Var') locals.add(t.name);
        else if (t?.kind === 'ArrayTerm' || t?.kind === 'SetTerm') t.items.forEach(grabArg);
        else if (t?.kind === 'ObjectTerm') t.entries.forEach(([, val]) => grabArg(val));
      };
      for (const arg of rule.args ?? []) grabArg(arg);
      collectLocals(rule);
    }
  }
  collectLocals(program.query);
  const visit = (node) => {
    if (node.target !== null) return;
    if (node.fn.kind === 'Ref' && node.fn.head.kind === 'Var' && locals.has(node.fn.head.name)) return;
    const name = dottedName(node.fn);
    if (name === null) return;
    const rs = ruleAt(program.tree, name);
    if (rs !== null && rs !== undefined && rs.kind !== 'function') {
      const n = node.args.length;
      errors.push({
        code: CODES.type,
        message: `function ${name} has arity 0, got ${n} argument${n === 1 ? '' : 's'}`,
      });
    } else {
      errors.push({ code: CODES.type, message: `undefined function ${name}` });
    }
  };
  for (const mod of orderedModules(program)) for (const rule of mod.rules) walkCalls(rule, visit);
  walkCalls(program.query, visit);
  if (errors.length > 0) throw new RegoError(errors);
}
