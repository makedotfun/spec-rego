// AST walks shared by L036-interpolation's compile checks: variable collection over terms
// and bodies, template part variables, else chains, and import aliases.

import { mapChildren } from '../../core/ast.js';

export function visit(node, fn) {
  if (node === null || typeof node !== 'object') return;
  fn(node);
  mapChildren(node, (child) => {
    visit(child, fn);
    return child;
  });
}

export function collectVars(node, out, pruneTemplates = false) {
  if (node === null || typeof node !== 'object') return;
  switch (node.kind) {
    case 'Var':
      out.push(node.name);
      break;
    case 'Ref':
      if (node.head.kind === 'Var') {
        if (node.head.name !== 'data' && node.head.name !== 'input') out.push(node.head.name);
      } else collectVars(node.head, out, pruneTemplates);
      for (const seg of node.path) collectVars(seg, out, pruneTemplates);
      break;
    case 'Call':
      if (node.fn.kind === 'Ref') {
        for (const seg of node.fn.path) collectVars(seg, out, pruneTemplates);
      } else collectVars(node.fn, out, pruneTemplates);
      for (const arg of node.args) collectVars(arg, out, pruneTemplates);
      break;
    case 'Template':
      for (const part of node.parts) {
        if (typeof part === 'string') continue;
        if (pruneTemplates) {
          if (part.kind === 'Var') out.push(part.name);
        } else collectVars(part, out, pruneTemplates);
      }
      break;
    default:
      mapChildren(node, (child) => {
        collectVars(child, out, pruneTemplates);
        return child;
      });
      break;
  }
}

export function patternVarsDeep(node, out) {
  if (node === null || typeof node !== 'object') return;
  if (node.kind === 'Var') {
    out.push(node.name);
    return;
  }
  if (node.kind === 'Template') {
    for (const part of node.parts) if (typeof part !== 'string') collectVars(part, out);
    return;
  }
  mapChildren(node, (child) => {
    patternVarsDeep(child, out);
    return child;
  });
}

export function templateVarsOf(node, out) {
  if (node === null || typeof node !== 'object') return;
  if (node.kind === 'Template') {
    for (const part of node.parts) if (typeof part !== 'string') collectVars(part, out);
    return;
  }
  mapChildren(node, (child) => {
    templateVarsOf(child, out);
    return child;
  });
}

export function bodyOccurrences(body, out) {
  for (const lit of body ?? []) {
    if (lit.kind === 'Some') continue;
    if (lit.kind === 'Every') {
      collectVars(lit.domain, out);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      bodyOccurrences(lit.left, out);
      bodyOccurrences(lit.right, out);
    } else if (lit.kind === 'SomeIn') {
      collectVars(lit.domain, out);
      patternVarsDeep(lit.key, out);
      patternVarsDeep(lit.value, out);
    } else {
      collectVars(lit.term, out);
    }
    for (const mod of lit.with ?? []) collectVars(mod.value, out);
  }
}

export function elseChain(rule) {
  const chain = [rule];
  let link = rule.else;
  while (link !== null && link !== undefined) {
    chain.push(link);
    link = link.else;
  }
  return chain;
}


export function aliasesOf(module) {
  const aliases = new Map();
  for (const imp of module.imports ?? []) {
    const segs = imp.path?.path ?? [];
    const name = imp.alias ?? segs[segs.length - 1]?.value;
    if (name !== undefined && imp.path !== undefined) aliases.set(name, { ref: imp.path });
  }
  return aliases;
}
