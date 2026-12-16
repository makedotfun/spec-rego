// The data refs a rule depends through (L033-recursion): every data ref of its body and
// head, in written order, as OPA walks a rule's dependencies for its graph. A body ref
// carries the index of its literal, a head ref the body's length, since the head is
// evaluated after the body. A ref inside a comprehension or an `every` also carries the
// variables that scope declares of its own, shadowing any outer variable of the name, so
// the outer body's bindings never narrow or explain it.

import { refSegments } from './terms.js';

// The variables a pattern term declares: itself, or those inside an array or object pattern.
function patternVars(node, out) {
  if (!node || typeof node !== 'object') return;
  if (node.kind === 'Var') out.add(node.name);
  else if (node.kind === 'ArrayTerm' || node.kind === 'SetTerm') {
    for (const item of node.items) patternVars(item, out);
  } else if (node.kind === 'ObjectTerm') {
    for (const [, v] of node.entries) patternVars(v, out);
  }
}

// The variables a comprehension body declares of its own, shadowing any outer variable of
// the name: assignment targets, `some` variables and `some ... in` variables.
function declaredIn(body, shadowed) {
  const out = new Set(shadowed);
  for (const lit of body) {
    if (lit.kind === 'Expr' && lit.term.kind === 'Call' && lit.term.infix === ':=') {
      patternVars(lit.term.args[0], out);
    } else if (lit.kind === 'Some') {
      for (const v of lit.vars) out.add(v.name);
    } else if (lit.kind === 'SomeIn') {
      if (lit.key) patternVars(lit.key, out);
      patternVars(lit.value, out);
    }
  }
  return out;
}

// Every data ref of a rule, in written order: the body literals first, each with its index,
// then the head at the body's length, as OPA walks a rule's dependencies. A ref inside a
// comprehension or an `every` carries the variables that scope shadows.
export function collectRefs(entry) {
  const out = [];
  const seen = new Set();
  const term = (node, at, shadowed) => {
    if (!node || typeof node !== 'object') return;
    switch (node.kind) {
      case 'Ref': {
        if (node.head.kind === 'Var' && node.head.name === 'data' && !seen.has(node)) {
          seen.add(node);
          out.push({ node, segs: refSegments(node), at, shadowed });
        }
        term(node.head, at, shadowed);
        for (const seg of node.path) term(seg, at, shadowed);
        break;
      }
      case 'Call':
        term(node.fn, at, shadowed);
        for (const arg of node.args) term(arg, at, shadowed);
        break;
      case 'ArrayTerm':
      case 'SetTerm':
        for (const item of node.items) term(item, at, shadowed);
        break;
      case 'ObjectTerm':
        for (const [k, v] of node.entries) {
          term(k, at, shadowed);
          term(v, at, shadowed);
        }
        break;
      case 'ArrayCompr':
      case 'SetCompr': {
        const inner = declaredIn(node.body, shadowed);
        term(node.term, at, inner);
        for (const lit of node.body) literal(lit, at, inner);
        break;
      }
      case 'ObjectCompr': {
        const inner = declaredIn(node.body, shadowed);
        term(node.key, at, inner);
        term(node.value, at, inner);
        for (const lit of node.body) literal(lit, at, inner);
        break;
      }
      case 'Template':
        for (const part of node.parts) if (typeof part !== 'string') term(part, at, shadowed);
        break;
      default:
        break;
    }
  };
  const literal = (lit, at, shadowed) => {
    switch (lit.kind) {
      case 'Expr':
        term(lit.term, at, shadowed);
        break;
      case 'SomeIn':
        if (lit.key) term(lit.key, at, shadowed);
        term(lit.value, at, shadowed);
        term(lit.domain, at, shadowed);
        break;
      case 'Every': {
        term(lit.domain, at, shadowed);
        const inner = new Set(shadowed);
        if (lit.key) patternVars(lit.key, inner);
        patternVars(lit.value, inner);
        for (const innerLit of lit.body) literal(innerLit, at, inner);
        break;
      }
      case 'And':
      case 'Or':
        for (const innerLit of lit.left) literal(innerLit, at, shadowed);
        for (const innerLit of lit.right) literal(innerLit, at, shadowed);
        break;
      default:
        break;
    }
    for (const mod of lit.with ?? []) {
      term(mod.target, at, shadowed);
      term(mod.value, at, shadowed);
    }
  };
  const body = entry.rule.body ?? [];
  body.forEach((lit, at) => literal(lit, at, new Set()));
  const at = body.length;
  for (const arg of entry.rule.args ?? []) term(arg, at, new Set());
  if (entry.rule.key) term(entry.rule.key, at, new Set());
  if (entry.rule.value) term(entry.rule.value, at, new Set());
  for (const seg of entry.rule.ref.path) term(seg, at, new Set());
  return out;
}

