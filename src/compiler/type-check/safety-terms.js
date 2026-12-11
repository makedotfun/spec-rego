// The safety stage's analysis (L035-type-check): OPA's safety stage reorders each body
// so a variable a later literal produces is safe, an eq or call produces its pattern
// variables only when the rest is safe, and an assign pattern binds only when it can
// match the other side's shape. The unsafe variables are reported in OPA's order: a
// literal's produced-side variables before its required ones, literals in source order,
// a rule's head before its body.


import { keyOf } from '../../core/value.js';
import { groundValue } from './types.js';

export function patternMatches(pattern, rhs) {
  if (pattern.kind === 'ArrayTerm') {
    if (rhs.kind !== 'ArrayTerm') return true;
    return pattern.items.length === rhs.items.length
      && pattern.items.every((item, i) => patternMatches(item, rhs.items[i]));
  }
  if (pattern.kind === 'ObjectTerm') {
    for (const [k, v] of pattern.entries) {
      // A non-ground key binds nothing, but the pattern can still match the shape.
      if (!isGroundKey(k)) continue;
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

// The variables a pattern binds when matched: array elements and object values under
// ground keys bind; set elements and object key variables (and values under them) never
// do, as OPA's safety stage judges object and set unification.
export function bindableVars(pattern, out = []) {
  if (!pattern || typeof pattern !== 'object') return out;
  switch (pattern.kind) {
    case 'Var':
      out.push(pattern.name);
      break;
    case 'ArrayTerm':
      for (const item of pattern.items) bindableVars(item, out);
      break;
    case 'ObjectTerm':
      for (const [k, v] of pattern.entries) {
        if (isGroundKey(k)) bindableVars(v, out);
      }
      break;
    default:
      break;
  }
  return out;
}

export function isGroundKey(k) {
  return groundValue(k) !== undefined || allVars(k).length === 0;
}

// The bindable variables of a pattern matched against a term of unknown shape: an
// object value binds when its key is safe (every variable in it known).
export function bindableVarsKnown(pattern, known, out = []) {
  if (!pattern || typeof pattern !== 'object') return out;
  switch (pattern.kind) {
    case 'Var':
      out.push(pattern.name);
      break;
    case 'ArrayTerm':
      for (const item of pattern.items) bindableVarsKnown(item, known, out);
      break;
    case 'ObjectTerm':
      for (const [k, v] of pattern.entries) {
        if (allVars(k).every((name) => known.has(name))) bindableVarsKnown(v, known, out);
      }
      break;
    default:
      break;
  }
  return out;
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

