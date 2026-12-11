// L021-not: name resolution inside `not { … }` bodies. The modules stage resolves refs and call targets in
// every body it knows; a `not` body is this leaf's, so its literals are resolved here with the same
// context the modules stage builds for the rule around it: package rules by name, `data` import aliases,
// and the locals in scope.

import { treeNodeAt } from '../../compiler/modules.js';
import { collectBodyLocals, collectBoundNames, resolveBody } from '../../compiler/modules/resolve.js';

function aliasesOf(mod) {
  const aliases = new Map();
  for (const imp of mod.imports ?? []) {
    if (imp.path.head.name !== 'data') continue;
    const last = imp.path.path[imp.path.path.length - 1];
    const name = imp.alias ?? (typeof last?.value === 'string' ? last.value : null);
    if (name !== null && !aliases.has(name)) aliases.set(name, { ref: imp.path, text: imp.text });
  }
  return aliases;
}

function localsOf(body, ctx) {
  const locals = new Set(ctx.locals);
  collectBodyLocals(body, locals);
  return { ...ctx, locals };
}

function resolveNestedTerms(node, ctx) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item) => resolveNestedTerms(item, ctx));
    return;
  }
  if (node.kind === 'ArrayCompr' || node.kind === 'SetCompr' || node.kind === 'ObjectCompr') {
    resolveNested(node.body, localsOf(node.body, ctx));
    return;
  }
  for (const [field, value] of Object.entries(node)) {
    if (field !== 'target' && field !== 'body') resolveNestedTerms(value, ctx);
  }
}

function resolveNested(body, ctx) {
  for (const lit of body) {
    if (lit.kind === 'Not') {
      lit.body = resolveBody(lit.body, ctx);
      resolveNested(lit.body, localsOf(lit.body, ctx));
    } else if (lit.kind === 'Every') {
      resolveNested(lit.body, localsOf(lit.body, ctx));
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      resolveNested(lit.left, ctx);
      resolveNested(lit.right, ctx);
    }
    resolveNestedTerms(lit, ctx);
  }
}

function ruleLocals(rule) {
  const locals = new Set();
  if (rule.args) for (const arg of rule.args) collectBoundNames(arg, locals);
  collectBodyLocals(rule.body, locals);
  return locals;
}

/** Resolves the refs and call targets of every `not` body of `program`. */
export function resolveNotBodies(program) {
  const tree = program.tree;
  const pkgRules = new Map();
  for (const mod of program.modules) {
    const key = mod.package.path.map((s) => s.value).join('/');
    if (!pkgRules.has(key)) pkgRules.set(key, new Set());
    for (const rule of mod.rules) pkgRules.get(key).add(rule.ref.head.name);
  }
  for (const mod of program.modules) {
    const key = mod.package.path.map((s) => s.value).join('/');
    const baseCtx = {
      tree, lookupNode: treeNodeAt, pkgScalars: mod.package.path,
      pkgRules: pkgRules.get(key) ?? new Set(), aliases: aliasesOf(mod), locals: new Set(),
    };
    for (const rule of mod.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        resolveNested(link.body, { ...baseCtx, locals: ruleLocals(link) });
      }
    }
  }
  const queryCtx = {
    tree, lookupNode: treeNodeAt, pkgScalars: [], pkgRules: new Set(), aliases: new Map(), locals: new Set(),
  };
  resolveNested(program.query, localsOf(program.query, queryCtx));
}
