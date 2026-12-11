// Expression safety flows (L035-type-check): an expression literal's required and
// produced variables and OPA's unsafe-variable order for it.

import { catalogueEntry } from '../../core/catalogue.js';
import { isCall, patternVars } from './reorder.js';
import { keyOf } from '../../core/value.js';
import {
  allVars, bindableVarsKnown, isGroundKey, sortedVars,
} from './safety-terms.js';
import { catalogueArity, functionArity, safetyTermFlow } from './safety-term-flow.js';
import { groundValue } from './types.js';
import { bindVars, eqOrder, memberOrder } from './safety-bind.js';

function absorbFlow(flow, required, produces) {
  for (const v of flow.required) required.add(v);
  for (const v of flow.produces) produces.add(v);
}

// The variables an assign pattern binds against its right side's shape, and the ones
// its shape blocks: an array of the wrong length and an object missing a ground key
// bind nothing at that node; an object value binds when its key is safe; a right side
// of unknown shape binds every variable under a safe key.
// An assign target's key variables are plain occurrences: only a variable produced
// by an eq, a call output, or a ref segment (not a local a `:=`, `some`, or an
// argument declared) makes its key safe and binds the value under it.
function assignKeyVars(pattern, out = []) {
  if (!pattern || typeof pattern !== 'object') return out;
  if (pattern.kind === 'ArrayTerm') for (const item of pattern.items) assignKeyVars(item, out);
  else if (pattern.kind === 'ObjectTerm') {
    for (const [k, v] of pattern.entries) {
      out.push(...allVars(k));
      assignKeyVars(v, out);
    }
  }
  return out;
}

// Whether `rhs` could still match a pattern of `kind`: its shape is unknown, or it is
// a comprehension of that kind. A scalar, a set, or the other composite never matches,
// so the pattern's variables stay unbound (`[x] := {1}` leaves x unsafe).
function shapeCouldMatch(kind, rhs) {
  return rhs.kind === 'Var' || rhs.kind === 'Ref' || rhs.kind === 'Call' || rhs.kind === 'Template' ||
    (kind === 'ArrayTerm' && rhs.kind === 'ArrayCompr') || (kind === 'ObjectTerm' && rhs.kind === 'ObjectCompr');
}

function matchObjectEntries(pattern, rhs) {
  const matched = [];
  let blocked = false;
  for (const [k, v] of pattern.entries) {
    if (k.kind === 'Var') {
      const entry = rhs.entries.find(([rk]) => rk.kind === 'Var' && rk.name === k.name);
      if (entry !== undefined) matched.push([v, entry[1]]);
      continue;
    }
    if (!isGroundKey(k)) continue;
    const entry = rhs.entries.find(([rk]) => {
      const rv = groundValue(rk);
      const key = groundValue(k);
      return key !== undefined && rv !== undefined && keyOf(rv) === keyOf(key);
    });
    if (entry === undefined) blocked = true;
    else matched.push([v, entry[1]]);
  }
  return { matched, blocked };
}

function assignBindsArray(pattern, rhs, plain, binds, hard) {
  if (rhs === null) {
    for (const v of bindableVarsKnown(pattern, plain)) binds.add(v);
  } else if (rhs.kind === 'ArrayTerm') {
    if (pattern.items.length === rhs.items.length) {
      pattern.items.forEach((item, i) => assignBinds(item, rhs.items[i], plain, binds, hard));
    }
  } else if (shapeCouldMatch('ArrayTerm', rhs)) {
    for (const v of bindableVarsKnown(pattern, plain)) binds.add(v);
  }
}

function assignBindsObject(pattern, rhs, plain, binds, hard) {
  if (rhs !== null && rhs.kind === 'ObjectTerm') {
    const { matched, blocked } = matchObjectEntries(pattern, rhs);
    if (!blocked) for (const [v, rv] of matched) assignBinds(v, rv, plain, binds, hard);
  } else if (rhs === null || shapeCouldMatch('ObjectTerm', rhs)) {
    for (const [k, v] of pattern.entries) {
      if (allVars(k).every((name) => plain.has(name))) assignBinds(v, null, plain, binds, hard);
    }
  }
}

function assignBinds(pattern, rhs, plain, binds, hard) {
  if (pattern.kind === 'Var') binds.add(pattern.name);
  else if (pattern.kind === 'ArrayTerm') assignBindsArray(pattern, rhs, plain, binds, hard);
  else if (pattern.kind === 'ObjectTerm') assignBindsObject(pattern, rhs, plain, binds, hard);
}

function assignFlow(term, produced, cx, plain = new Set()) {
  const required = new Set();
  const produces = new Set();
  const hard = new Set();
  const rhsFlow = safetyTermFlow(term.args[1], produced, cx, plain);
  absorbFlow(rhsFlow, required, produces);
  const binds = new Set();
  assignBinds(term.args[0], term.args[1], plain, binds, hard);
  for (const v of binds) produces.add(v);
  // Only a key variable produced non-plainly is unsafe despite being produced; a
  // pattern variable a mismatched shape leaves unbound is unsafe only while nothing
  // else produces it (`[x, y] := [1]; x = 1` leaves y unsafe alone).
  for (const v of assignKeyVars(term.args[0])) if (!plain.has(v)) hard.add(v);
  let exprUnsafe = null;
  if (rhsFlow.unsafeTerm) {
    // The right side is an unsafe expression (an eq call): it binds nothing, and when
    // every variable it would have bound is produced elsewhere the expression itself
    // is reported unsafe (`x := eq(1, 1); x = 1`).
    exprUnsafe = [...binds];
    for (const v of binds) produces.delete(v);
  }
  const order = [...sortedVars(allVars(term.args[0])), ...sortedVars(allVars(term.args[1]))];
  return { required, produces, hard, exprUnsafe, order, plain: new Set(rhsFlow.produces) };
}

function eqFlow(term, produced, cx, plain = new Set()) {
  const required = new Set();
  const produces = new Set();
  const [a, b] = term.args;
  const flowA = safetyTermFlow(a, produced, cx, plain);
  const flowB = safetyTermFlow(b, produced, cx, plain);
  for (const v of flowA.produces) produces.add(v);
  for (const v of flowB.produces) produces.add(v);
  {
    let grew = true;
    while (grew) {
      grew = false;
      const known = new Set([...produced, ...produces]);
      const bound = [
        ...(flowB.unsafeTerm ? [] : bindVars(a, b, known, cx)),
        ...(flowA.unsafeTerm ? [] : bindVars(b, a, known, cx)),
      ];
      for (const v of bound) {
        if (!produces.has(v)) {
          produces.add(v);
          grew = true;
        }
      }
    }
  }
  for (const v of flowA.required) if (!produces.has(v)) required.add(v);
  for (const v of flowB.required) if (!produces.has(v)) required.add(v);
  return { required, produces, hard: new Set(), order: eqOrder(a, b, flowA, flowB, produces), plain: new Set(produces) };
}

function refHeadRefVars(term, out) {
  if (term.head.kind === 'Var') {
    if (term.head.name !== 'data' && term.head.name !== 'input') out.add(term.head.name);
  } else refHeadVars(term.head, out);
  for (const seg of term.path) refHeadVars(seg, out);
}

function refHeadCallVars(term, out) {
  if (term.fn.kind === 'Ref') for (const seg of term.fn.path) refHeadVars(seg, out);
  else refHeadVars(term.fn, out);
  for (const a of term.args) refHeadVars(a, out);
}

function comprRefHeadVars(term, out) {
  if (term.kind === 'ObjectCompr') {
    refHeadVars(term.key, out);
    refHeadVars(term.value, out);
  } else refHeadVars(term.term, out);
}

function refHeadVars(term, out = new Set()) {
  if (!term || typeof term !== 'object') return out;
  switch (term.kind) {
    case 'Ref':
      refHeadRefVars(term, out);
      break;
    case 'Call':
      refHeadCallVars(term, out);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) refHeadVars(item, out);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        refHeadVars(k, out);
        refHeadVars(v, out);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      comprRefHeadVars(term, out);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') refHeadVars(part, out);
      break;
    default:
      break;
  }
  return out;
}

function callOrder(term, arity, hasOut, inQuery) {
  if (term.target?.kind === 'builtin' && (term.target.name === 'internal.member_2' || term.target.name === 'internal.member_3')) {
    return memberOrder(term, inQuery);
  }
  const outVars = hasOut ? patternVars(term.args[arity]) : [];
  const fnVars = term.fn.kind === 'Ref' ? term.fn.path.flatMap((s) => allVars(s)) : allVars(term.fn);
  const inArgs = hasOut ? term.args.slice(0, arity) : term.args;
  const directVars = inArgs.filter((a) => a.kind === 'Var').map((a) => a.name);
  const plainVars = inArgs.filter((a) => a.kind !== 'Call' && a.kind !== 'Var').flatMap((a) => allVars(a));
  const deferredVars = inArgs.filter((a) => a.kind === 'Call').flatMap((a) => sortedVars(allVars(a)));
  const heads = new Set();
  for (const a of inArgs) refHeadVars(a, heads);
  const vars = [...sortedVars(outVars), ...sortedVars(fnVars), ...sortedVars([...plainVars, ...directVars]), ...deferredVars];
  // The query output variable is unsafe only when a non-ref-head variable is.
  const wildcard = inQuery && vars.some((v) => !heads.has(v)) ? ['_'] : [];
  return [...wildcard, ...vars];
}

function callFlow(term, produced, cx, inQuery, plain = new Set()) {
  const required = new Set();
  const produces = new Set();
  const arity = term.target?.kind === 'builtin'
    ? catalogueArity(term.target.name)
    : term.target?.kind === 'function' ? functionArity(term, cx) : undefined;
  const hasOut = arity !== undefined && term.args.length === arity + 1;
  absorbFlow(safetyTermFlow(term, produced, cx, plain), required, produces);
  const order = isCall(term, 'assign') && term.args.length === 3
    ? term.args.flatMap((a) => sortedVars(allVars(a)))
    : callOrder(term, arity, hasOut, inQuery);
  return { required, produces, hard: new Set(), order, plain: new Set(produces) };
}

function termFlow(term, produced, cx, inQuery, plain = new Set()) {
  const required = new Set();
  const produces = new Set();
  absorbFlow(safetyTermFlow(term, produced, cx, plain), required, produces);
  if (inQuery && term.kind === 'Var') {
    // The query's generated output variable is unsafe only with the variable itself.
    if (required.has(term.name)) required.add('_');
    return { required, produces, hard: new Set(), order: [term.name, '_'], plain: new Set(produces) };
  }
  if (inQuery && term.kind === 'Ref' && term.head.kind === 'Var' && catalogueEntry(term.head.name) !== undefined) {
    if (required.size > 0) required.add('_');
    return { required, produces, hard: new Set(), order: ['_', ...sortedVars(allVars(term))], plain: new Set(produces) };
  }
  return { required, produces, hard: new Set(), order: sortedVars(allVars(term)), plain: new Set(produces) };
}

function equalFlow(term, produced, cx, inQuery = false, plain = new Set()) {
  const required = new Set();
  const produces = new Set();
  const [a, b] = term.args;
  const flowA = safetyTermFlow(a, produced, cx, plain);
  const flowB = safetyTermFlow(b, produced, cx, plain);
  for (const v of flowA.produces) produces.add(v);
  for (const v of flowB.produces) produces.add(v);
  for (const v of flowA.required) if (!produces.has(v)) required.add(v);
  for (const v of flowB.required) if (!produces.has(v)) required.add(v);
  const order = eqOrder(a, b, flowA, flowB, produces);
  if (inQuery && required.size > 0) {
    required.add('_');
    order.push('_');
  }
  return { required, produces, hard: new Set(), order, plain: new Set(produces) };
}

export function safetyExprFlow(term, produced, cx, inQuery = false, plain = new Set()) {
  if (isCall(term, 'assign') && term.args.length === 2) return assignFlow(term, produced, cx, plain);
  if (isCall(term, 'eq') && term.args.length === 2) return eqFlow(term, produced, cx, plain);
  if (isCall(term, 'equal') && term.args.length === 2) return equalFlow(term, produced, cx, inQuery, plain);
  if (term.kind === 'Call') return callFlow(term, produced, cx, inQuery, plain);
  return termFlow(term, produced, cx, inQuery, plain);
}

