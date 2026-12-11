// Argument-template resolution for L036-interpolation: the resolve stage readies a rule's
// ref, key, value and body but not its arguments, so a call inside an argument's template
// part reaches evaluation without its target. This finishing rewrite gives those calls
// their targets as the resolve stage does elsewhere: a catalogue name its builtin, a
// qualified or imported function its rule set. A bare name stays a variable there, as OPA
// reads it: only calls resolve.

import { mapChildren } from '../../core/ast.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { CODES, regoError } from '../../core/errors.js';
import { nodeAt } from '../../core/rule-tree.js';
import { aliasesOf } from './walk.js';

// The resolve stage readies a rule's ref, key, value and body but not its arguments, so a
// call inside an argument's template part reaches evaluation without its target. This
// finishing rewrite gives those calls their targets as the resolve stage does elsewhere:
// a catalogue name its builtin, a qualified or imported function its rule set. A bare name
// stays a variable there, as OPA reads it: only calls resolve.
function aliasRefOf(alias, extraPath, text) {
  return { ...alias.ref, text, path: [...alias.ref.path, ...extraPath] };
}

function dottedNameOf(fn) {
  if (fn.kind !== 'Ref' || fn.head.kind !== 'Var') return null;
  if (!fn.path.every((s) => s.kind === 'Scalar' && typeof s.value === 'string')) return null;
  return [fn.head.name, ...fn.path.map((s) => s.value)].join('.');
}

function functionTargetOf(path, ctx) {
  return nodeAt(ctx.tree, path)?.rules?.kind === 'function' ? { kind: 'function', path } : null;
}

function resolveCallNode(node, ctx) {
  const args = node.args.map((a) => resolveNode(a, ctx));
  let fn = node.fn;
  if (fn.kind === 'Ref') {
    fn = { ...fn, head: resolveNode(fn.head, ctx), path: fn.path.map((s) => resolveNode(s, ctx)) };
  } else {
    fn = resolveNode(fn, ctx);
  }
  const dotted = dottedNameOf(fn);
  if (dotted !== null && catalogueEntry(dotted) !== undefined) {
    return { ...node, fn, args, target: { kind: 'builtin', name: dotted } };
  }
  if (fn.kind === 'Ref' && fn.head.kind === 'Var' && fn.head.name === 'data' && fn.path.every((s) => s.kind === 'Scalar')) {
    const target = functionTargetOf(fn.path.map((s) => s.value), ctx);
    if (target === null) throw regoError(CODES.type, `undefined function ${dotted}`);
    return { ...node, fn, args, target };
  }
  if (fn.kind === 'Ref' && fn.head.kind === 'Var' && fn.path.length === 0) {
    const alias = ctx.aliases.get(fn.head.name);
    if (alias !== undefined) {
      const path = [...alias.ref.path.map((s) => s.value)];
      const target = functionTargetOf(path, ctx);
      if (target === null) throw regoError(CODES.type, `undefined function ${fn.head.name}`);
      return { ...node, fn: aliasRefOf(alias, [], fn.text), args, target };
    }
  }
  return { ...node, fn, args, target: node.target ?? null };
}

function resolveNode(node, ctx) {
  if (node === null || typeof node !== 'object') return node;
  switch (node.kind) {
    case 'Call':
      return resolveCallNode(node, ctx);
    case 'Template':
      return { ...node, parts: node.parts.map((p) => (typeof p === 'string' ? p : resolveNode(p, ctx))) };
    case 'Ref':
      return { ...node, head: resolveNode(node.head, ctx), path: node.path.map((s) => resolveNode(s, ctx)) };
    default:
      return mapChildren(node, (child) => resolveNode(child, ctx));
  }
}

export function resolveArgTemplates(program) {
  for (const module of program.modules) {
    const ctx = { aliases: aliasesOf(module), tree: program.tree };
    for (const rule of module.rules ?? []) {
      if (!rule.args) continue;
      rule.args = rule.args.map((arg) => resolveNode(arg, ctx));
    }
  }
}
