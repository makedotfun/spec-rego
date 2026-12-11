// A term's safety flow (L035-type-check): the variables a term requires and the ones
// it produces when those are met (a ref's segment variables when its head is safe, a
// call's output pattern when its inputs are).

import { catalogueEntry } from '../../core/catalogue.js';
import { allVars, bindableVars } from './safety-terms.js';

// A term's safety flow: the variables it requires and the ones it produces when those are
// met (a ref's segment variables when its head is safe, a call's output pattern when its
// inputs are).
export function safetyTermFlow(term, produced, cx, plain = new Set()) {
  const state = { required: new Set(), produces: new Set(), requiredOcc: new Set(), produced, cx, plain };
  walkTerm(term, state);
  // A segment variable that also occurs in a required position of the same term is
  // required, not produced: the ref segment does not bind it for the other occurrence.
  for (const v of [...state.produces]) {
    if (state.requiredOcc.has(v) && !produced.has(v)) state.produces.delete(v);
  }
  for (const v of state.produces) state.required.delete(v);
  return { required: state.required, produces: state.produces, unsafeTerm: state.unsafeTerm === true };
}

function walkTerm(node, state) {
  if (!node || typeof node !== 'object') return;
  switch (node.kind) {
    case 'Var':
      if (!state.produced.has(node.name)) {
        state.required.add(node.name);
        state.requiredOcc.add(node.name);
      }
      break;
    case 'Ref':
      walkRef(node, state);
      break;
    case 'Call':
      walkCall(node, state);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of node.items) walkTerm(item, state);
      break;
    case 'ObjectTerm':
      for (const [k, v] of node.entries) {
        walkTerm(k, state);
        walkTerm(v, state);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      walkCompr(node, state);
      break;
    case 'Template':
      for (const part of node.parts) if (typeof part !== 'string') walkTerm(part, state);
      break;
    default:
      break;
  }
}

function walkRef(node, state) {
  let headSafe;
  if (node.head.kind === 'Var') {
    headSafe = state.produced.has(node.head.name) || node.head.name === 'data' || node.head.name === 'input';
    if (!headSafe) state.required.add(node.head.name);
  } else {
    const before = state.required.size;
    walkTerm(node.head, state);
    headSafe = state.required.size === before;
  }
  for (const seg of node.path) {
    if (seg.kind === 'Var') {
      if (headSafe) state.produces.add(seg.name);
      else state.required.add(seg.name);
    } else walkTerm(seg, state);
  }
}

function walkCall(node, state) {
  // An eq call nested in a term is an unsafe expression in OPA's safety stage: it
  // produces nothing and poisons the term holding it. An eq's extra argument is never
  // an output argument either.
  const isEq = node.target?.kind === 'builtin' && node.target.name === 'eq';
  if (isEq) state.unsafeTerm = true;
  const arity = node.target?.kind === 'builtin'
    ? catalogueArity(node.target.name)
    : node.target?.kind === 'function' ? functionArity(node, state.cx) : undefined;
  const hasOut = !isEq && arity !== undefined && node.args.length === arity + 1;
  const inputs = hasOut ? node.args.slice(0, arity) : node.args;
  if (node.fn.kind === 'Ref') {
    for (const seg of node.fn.path) walkTerm(seg, state);
  } else walkTerm(node.fn, state);
  for (const arg of inputs) walkTerm(arg, state);
  if (hasOut) {
    const outVars = bindableVars(node.args[arity]);
    const inputsSafe = [...state.required].every((v) => state.produced.has(v));
    walkTerm(node.args[arity], state);
    for (const v of outVars) {
      state.required.delete(v);
      if (inputsSafe) {
        state.produces.add(v);
        state.requiredOcc.delete(v);
      } else state.required.add(v);
    }
  }
}

function walkCompr(node, state) {
  const inner = state.cx.safetyBody(node.body, state.produced, state.cx, false, state.plain);
  for (const v of inner.unsafe) state.required.add(v);
  const terms = node.kind === 'ObjectCompr' ? [node.key, node.value] : [node.term];
  for (const t of terms) {
    for (const v of allVars(t)) if (!inner.produced.has(v)) state.required.add(v);
  }
}

export function catalogueArity(name) {
  return catalogueEntry(name)?.arity;
}

export function functionArity(node, cx) {
  const rs = cx.nodeAt(cx.tree, node.target.path)?.rules;
  return rs?.rules[0]?.args?.length ?? rs?.default?.args?.length;
}

// A literal's safety flow: the variables it requires, the ones it produces when safe, the
// ones unsafe however the body reorders (an object pattern's variable keys), and the
// order OPA reports its unsafe variables in (each side's variables sorted).

export function patternVarsOf(lit) {
  return [...(lit.key ? bindableVars(lit.key) : []), ...bindableVars(lit.value)];
}
