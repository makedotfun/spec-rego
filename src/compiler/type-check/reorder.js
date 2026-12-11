// The order a body is type-checked in (L035-type-check): OPA's safety stage reorders each
// body so every variable is bound before it is used, and the type checker reads that order.
// This computes the same order from each literal's required and produced variables: a literal
// whose required variables are all produced already goes next, in source order among those
// ready. A body the safety check passed always has a ready literal; the fallback keeps the
// first remaining one so checking never stalls.

import { catalogueEntry } from '../../core/catalogue.js';
import { ROOT_DOCUMENTS } from '../../core/syntax.js';

const ROOTS = new Set(ROOT_DOCUMENTS);

/** The variables a pattern term binds. */
export function patternVars(term, out = []) {
  if (!term || typeof term !== 'object') return out;
  if (term.kind === 'Var') out.push(term.name);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) patternVars(item, out);
  } else if (term.kind === 'ObjectTerm') {
    for (const [, v] of term.entries) patternVars(v, out);
  }
  return out;
}

export function isCall(term, name) {
  return term.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === name;
}

function callArity(term, cx) {
  if (term.target?.kind === 'builtin') return catalogueEntry(term.target.name)?.arity;
  if (term.target?.kind === 'function') {
    const rs = cx.nodeAt(cx.tree, term.target.path)?.rules;
    return rs?.rules[0]?.args?.length ?? rs?.default?.args?.length;
  }
  return undefined;
}

// The variables a body declares with `:=` or `some`: produced by their declaration, never
// by a ref segment or a pattern that mentions them.
function declaredVars(body, out = new Set()) {
  for (const lit of body) {
    if (lit.kind === 'Expr' && isCall(lit.term, 'assign') && lit.term.args.length === 2) {
      for (const v of patternVars(lit.term.args[0])) out.add(v);
    } else if (lit.kind === 'Some') {
      for (const v of lit.vars) out.add(v.name);
    } else if (lit.kind === 'And') {
      declaredVars(lit.left, out);
      declaredVars(lit.right, out);
    }
  }
  return out;
}

// The variables `term` needs from `produced` and the ones it produces itself: a ref's
// variable segment is produced when its head is safe, an output argument's pattern is
// produced by its call, a comprehension's body binds its own.
export function termFlow(term, produced, cx, declared = new Set()) {
  const ctx = { required: new Set(), made: new Set(), cx, declared };
  walkNode(term, new Set(produced), ctx);
  for (const v of ctx.made) ctx.required.delete(v);
  return { required: ctx.required, produced: ctx.made };
}

function walkNode(node, safe, ctx) {
  if (!node || typeof node !== 'object') return;
  const walk = (n, s) => walkNode(n, s, ctx);
  switch (node.kind) {
    case 'Var':
      if (!ROOTS.has(node.name) && !safe.has(node.name)) ctx.required.add(node.name);
      break;
    case 'Ref':
      walkRef(node, safe, ctx);
      break;
    case 'Call':
      callFlow(node, safe, ctx.cx, ctx.required, ctx.made, walk, ctx.declared);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of node.items) walk(item, safe);
      break;
    case 'ObjectTerm':
      for (const [k, v] of node.entries) {
        walk(k, safe);
        walk(v, safe);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      walkCompr(node, safe, ctx);
      break;
    case 'Template':
      for (const part of node.parts) if (typeof part !== 'string') walk(part, safe);
      break;
    default:
      break;
  }
}

function walkRef(node, safe, ctx) {
  let headSafe;
  if (node.head.kind === 'Var') {
    headSafe = ROOTS.has(node.head.name) || safe.has(node.head.name);
    if (!headSafe) ctx.required.add(node.head.name);
  } else {
    walkNode(node.head, safe, ctx);
    headSafe = true;
  }
  for (const seg of node.path) {
    if (seg.kind === 'Var') {
      if (headSafe && !ctx.declared.has(seg.name)) {
        safe.add(seg.name);
        ctx.made.add(seg.name);
      } else if (!safe.has(seg.name)) ctx.required.add(seg.name);
    } else walkNode(seg, safe, ctx);
  }
}

function walkCompr(node, safe, ctx) {
  const inner = bodyFlow(node.body, safe, ctx.cx);
  for (const v of inner.required) ctx.required.add(v);
  const innerSafe = new Set([...safe, ...inner.produced]);
  if (node.kind === 'ObjectCompr') {
    walkNode(node.key, innerSafe, ctx);
    walkNode(node.value, innerSafe, ctx);
  } else walkNode(node.term, innerSafe, ctx);
}

function callFlow(node, safe, cx, required, made, walk, declared = new Set()) {
  if (isCall(node, 'assign')) {
    walk(node.args[1], safe);
    for (const v of patternVars(node.args[0])) {
      safe.add(v);
      made.add(v);
    }
    return;
  }
  if (isCall(node, 'eq')) {
    const [a, b] = node.args;
    const flowA = termFlow(a, safe, cx);
    const flowB = termFlow(b, safe, cx);
    const patA = patternVars(a).filter((v) => !declared.has(v));
    const patB = patternVars(b).filter((v) => !declared.has(v));
    const known = new Set([...safe, ...flowA.produced, ...flowB.produced]);
    const groundable = (req, pat) => [...req].every((v) => known.has(v) || pat.includes(v));
    if (groundable(flowB.required, patA)) for (const v of patA) known.add(v);
    if (groundable(flowA.required, patB)) for (const v of patB) known.add(v);
    for (const v of known) {
      safe.add(v);
      made.add(v);
    }
    for (const v of [...flowA.required, ...flowB.required]) if (!known.has(v)) required.add(v);
    return;
  }
  const arity = callArity(node, cx);
  const hasOut = arity !== undefined && node.args.length === arity + 1;
  const inputs = hasOut ? node.args.slice(0, arity) : node.args;
  for (const arg of inputs) walk(arg, safe);
  if (hasOut) {
    const outVars = patternVars(node.args[arity]);
    walk(node.args[arity], new Set([...safe, ...outVars]));
    for (const v of outVars) {
      safe.add(v);
      made.add(v);
    }
  }
}

// A literal's flow: what it requires of `produced` and what it adds. Inside a negation
// nothing is produced: every variable it would produce must already be produced outside.
function literalFlow(lit, produced, cx, declared = new Set()) {
  const required = new Set();
  const made = new Set();
  const safe = new Set(produced);
  const absorb = (flow) => {
    for (const v of flow.required) required.add(v);
    for (const v of flow.produced) {
      safe.add(v);
      made.add(v);
    }
  };
  for (const m of lit.with ?? []) absorb(termFlow(m.value, safe, cx, declared));
  if (lit.negated) {
    const inner = literalFlow({ ...lit, negated: false, with: [] }, safe, cx, declared);
    for (const v of inner.required) required.add(v);
    for (const v of inner.produced) if (!safe.has(v)) required.add(v);
    return { required, produced: made };
  }
  switch (lit.kind) {
    case 'Expr':
      absorb(termFlow(lit.term, safe, cx, declared));
      break;
    case 'SomeIn': {
      absorb(termFlow(lit.domain, safe, cx, declared));
      for (const v of patternVarsOf(lit)) {
        safe.add(v);
        made.add(v);
      }
      break;
    }
    case 'Every': {
      absorb(termFlow(lit.domain, safe, cx, declared));
      const innerSafe = new Set([...safe, ...patternVarsOf(lit)]);
      const inner = bodyFlow(lit.body, innerSafe, cx);
      for (const v of inner.required) if (!innerSafe.has(v)) required.add(v);
      break;
    }
    case 'And': {
      absorb(bodyFlow(lit.left, safe, cx));
      absorb(bodyFlow(lit.right, safe, cx));
      break;
    }
    case 'Or': {
      for (const side of [lit.left, lit.right]) {
        const flow = bodyFlow(side, safe, cx);
        for (const v of flow.required) required.add(v);
      }
      break;
    }
    default:
      break;
  }
  return { required, produced: made };
}

function patternVarsOf(lit) {
  return [...(lit.key ? patternVars(lit.key) : []), ...patternVars(lit.value)];
}

function bodyFlow(body, produced, cx) {
  const required = new Set();
  const made = new Set();
  const safe = new Set(produced);
  const declared = declaredVars(body);
  for (const lit of body) {
    const flow = literalFlow(lit, safe, cx, declared);
    for (const v of flow.required) required.add(v);
    for (const v of flow.produced) {
      safe.add(v);
      made.add(v);
    }
  }
  return { required, produced: made };
}

/**
 * `body` in the order the type checker reads it: repeatedly the first remaining literal
 * whose required variables are all in `produced` (the names bound before the body), adding
 * each taken literal's produced variables.
 */
export function reorderBody(body, produced, cx) {
  const safe = new Set(produced);
  const declared = declaredVars(body);
  const remaining = [...body];
  const out = [];
  while (remaining.length > 0) {
    let idx = remaining.findIndex((lit) => {
      const flow = literalFlow(lit, safe, cx, declared);
      return [...flow.required].every((v) => safe.has(v));
    });
    if (idx === -1) idx = 0;
    const [lit] = remaining.splice(idx, 1);
    out.push(lit);
    for (const v of literalFlow(lit, safe, cx, declared).produced) safe.add(v);
  }
  return out;
}
