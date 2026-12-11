// The safety stage's analysis (L035-type-check): OPA's safety stage reorders each body
// so a variable a later literal produces is safe, an eq or call produces its pattern
// variables only when the rest is safe, and an assign pattern binds only when it can
// match the other side's shape. The unsafe variables are reported in OPA's order: a
// literal's produced-side variables before its required ones, literals in source order,
// a rule's head before its body.


import { keyOf } from '../../core/value.js';
import { groundValue } from './types.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { patternVars } from './reorder.js';

export function patternMatches(pattern, rhs) {
  if (pattern.kind === 'ArrayTerm') {
    if (rhs.kind !== 'ArrayTerm') return true;
    return pattern.items.length === rhs.items.length
      && pattern.items.every((item, i) => patternMatches(item, rhs.items[i]));
  }
  if (pattern.kind === 'ObjectTerm') {
    for (const [k, v] of pattern.entries) {
      if (k.kind === 'Var') return false;
      if (rhs.kind === 'ObjectTerm') {
        const key = groundValue(k);
        if (key === undefined) continue;
        const entry = rhs.entries.find(([rk]) => {
          const rv = groundValue(rk);
          return rv !== undefined && keyOf(rv) === keyOf(key);
        });
        if (entry === undefined || !patternMatches(v, entry[1])) return false;
      }
    }
    return true;
  }
  return true;
}

// Whether two eq sides can unify at all, as OPA's safety stage judges: array literals of
// different lengths cannot, and an object literal's ground key needs the same key or a
// variable key on the other side. Variable keys bind under eq, unlike under assign.
export function eqPatternMatches(a, b) {
  if (a.kind === 'ArrayTerm' && b.kind === 'ArrayTerm') {
    return a.items.length === b.items.length
      && a.items.every((item, i) => eqPatternMatches(item, b.items[i]));
  }
  if (a.kind === 'ObjectTerm' && b.kind === 'ObjectTerm') {
    const sideOk = (x, y) => x.entries.every(([k, v]) => {
      const key = groundValue(k);
      if (key === undefined) return true;
      const entry = y.entries.find(([yk]) => {
        const yv = groundValue(yk);
        return yv !== undefined && keyOf(yv) === keyOf(key);
      });
      if (entry !== undefined) return eqPatternMatches(v, entry[1]);
      return y.entries.some(([yk]) => groundValue(yk) === undefined);
    });
    return sideOk(a, b) && sideOk(b, a);
  }
  return true;
}

export function objectPatternVarKeys(pattern, out = []) {
  if (!pattern || typeof pattern !== 'object') return out;
  if (pattern.kind === 'ObjectTerm') {
    for (const [k, v] of pattern.entries) {
      if (k.kind === 'Var') out.push(k.name);
      objectPatternVarKeys(v, out);
    }
  } else if (pattern.kind === 'ArrayTerm' || pattern.kind === 'SetTerm') {
    for (const item of pattern.items) objectPatternVarKeys(item, out);
  }
  return out;
}

// Every variable name occurring in a term, for OPA's unsafe-variable ordering.
export function allVars(term, out = []) {
  if (!term || typeof term !== 'object') return out;
  switch (term.kind) {
    case 'Var':
      out.push(term.name);
      break;
    case 'Ref':
      refVars(term, out);
      break;
    case 'Call':
      callVars(term, out);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) allVars(item, out);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        allVars(k, out);
        allVars(v, out);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      comprVars(term, out);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') allVars(part, out);
      break;
    default:
      break;
  }
  return out;
}

function refVars(term, out) {
  if (term.head.kind === 'Var') {
    if (term.head.name !== 'data' && term.head.name !== 'input') out.push(term.head.name);
  } else allVars(term.head, out);
  for (const s of term.path) allVars(s, out);
}

function callVars(term, out) {
  if (term.fn.kind === 'Ref') {
    for (const s of term.fn.path) allVars(s, out);
  } else allVars(term.fn, out);
  for (const a of term.args) allVars(a, out);
}

function comprVars(term, out) {
  if (term.kind === 'ObjectCompr') {
    allVars(term.key, out);
    allVars(term.value, out);
  } else allVars(term.term, out);
  for (const lit of term.body) litVars(lit, out);
}

function litVars(lit, out) {
  if (lit.kind === 'Expr') allVars(lit.term, out);
  else if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
    if (lit.key) allVars(lit.key, out);
    allVars(lit.value, out);
    allVars(lit.domain, out);
    if (lit.kind === 'Every') for (const inner of lit.body) litVars(inner, out);
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    for (const inner of lit.left) litVars(inner, out);
    for (const inner of lit.right) litVars(inner, out);
  }
  for (const m of lit.with ?? []) allVars(m.value, out);
  return out;
}

export function sortedVars(vars) {
  return [...new Set(vars)].sort();
}

// A term's safety flow: the variables it requires and the ones it produces when those are
// met (a ref's segment variables when its head is safe, a call's output pattern when its
// inputs are).
export function safetyTermFlow(term, produced, cx) {
  const state = { required: new Set(), produces: new Set(), requiredOcc: new Set(), produced, cx };
  walkTerm(term, state);
  // A segment variable that also occurs in a required position of the same term is
  // required, not produced: the ref segment does not bind it for the other occurrence.
  for (const v of [...state.produces]) {
    if (state.requiredOcc.has(v) && !produced.has(v)) state.produces.delete(v);
  }
  for (const v of state.produces) state.required.delete(v);
  return { required: state.required, produces: state.produces };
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
    headSafe = state.produced.has(node.head.name) || node.head.name === 'data' || node.head.name === 'input' ||
      catalogueEntry(node.head.name) !== undefined;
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
  const arity = node.target?.kind === 'builtin'
    ? catalogueArity(node.target.name)
    : node.target?.kind === 'function' ? functionArity(node, state.cx) : undefined;
  const hasOut = arity !== undefined && node.args.length === arity + 1;
  const inputs = hasOut ? node.args.slice(0, arity) : node.args;
  if (node.fn.kind === 'Ref') {
    for (const seg of node.fn.path) walkTerm(seg, state);
  } else walkTerm(node.fn, state);
  for (const arg of inputs) walkTerm(arg, state);
  if (hasOut) {
    const outVars = patternVars(node.args[arity]);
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
  const inner = state.cx.safetyBody(node.body, state.produced, state.cx);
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
  return [...(lit.key ? patternVars(lit.key) : []), ...patternVars(lit.value)];
}
