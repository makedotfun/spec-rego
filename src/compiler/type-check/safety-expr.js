// Expression safety flows (L035-type-check): an expression literal's required and
// produced variables and OPA's unsafe-variable order for it.

import { catalogueEntry } from '../../core/catalogue.js';
import { isCall, patternVars } from './reorder.js';
import {
  allVars, catalogueArity, eqPatternMatches, functionArity, objectPatternVarKeys,
  patternMatches, safetyTermFlow, sortedVars,
} from './safety-terms.js';
import { bindVars, eqOrder, memberOrder } from './safety-bind.js';

function absorbFlow(flow, required, produces) {
  for (const v of flow.required) required.add(v);
  for (const v of flow.produces) produces.add(v);
}

function assignFlow(term, produced, cx) {
  const required = new Set();
  const produces = new Set();
  const hard = new Set();
  const rhsFlow = safetyTermFlow(term.args[1], produced, cx);
  absorbFlow(rhsFlow, required, produces);
  for (const v of patternVars(term.args[0])) produces.add(v);
  for (const v of objectPatternVarKeys(term.args[0])) hard.add(v);
  if (!patternMatches(term.args[0], term.args[1])) {
    for (const v of patternVars(term.args[0])) required.add(v);
  }
  const order = [...sortedVars(allVars(term.args[0])), ...sortedVars(allVars(term.args[1]))];
  return { required, produces, hard, order };
}

function eqFlow(term, produced, cx) {
  const required = new Set();
  const produces = new Set();
  const [a, b] = term.args;
  const flowA = safetyTermFlow(a, produced, cx);
  const flowB = safetyTermFlow(b, produced, cx);
  for (const v of flowA.produces) produces.add(v);
  for (const v of flowB.produces) produces.add(v);
  if (eqPatternMatches(a, b)) {
    let grew = true;
    while (grew) {
      grew = false;
      const known = new Set([...produced, ...produces]);
      for (const v of [...bindVars(a, b, known, cx), ...bindVars(b, a, known, cx)]) {
        if (!produces.has(v)) {
          produces.add(v);
          grew = true;
        }
      }
    }
  }
  for (const v of flowA.required) if (!produces.has(v)) required.add(v);
  for (const v of flowB.required) if (!produces.has(v)) required.add(v);
  return { required, produces, hard: new Set(), order: eqOrder(a, b, flowA, flowB, produces) };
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

function callFlow(term, produced, cx, inQuery) {
  const required = new Set();
  const produces = new Set();
  const arity = term.target?.kind === 'builtin'
    ? catalogueArity(term.target.name)
    : term.target?.kind === 'function' ? functionArity(term, cx) : undefined;
  const hasOut = arity !== undefined && term.args.length === arity + 1;
  absorbFlow(safetyTermFlow(term, produced, cx), required, produces);
  const order = isCall(term, 'assign') && term.args.length === 3
    ? term.args.flatMap((a) => sortedVars(allVars(a)))
    : callOrder(term, arity, hasOut, inQuery);
  return { required, produces, hard: new Set(), order };
}

function termFlow(term, produced, cx, inQuery) {
  const required = new Set();
  const produces = new Set();
  absorbFlow(safetyTermFlow(term, produced, cx), required, produces);
  if (inQuery && term.kind === 'Var') {
    required.add('_');
    return { required, produces, hard: new Set(), order: ['_', term.name] };
  }
  if (inQuery && term.kind === 'Ref' && term.head.kind === 'Var' && catalogueEntry(term.head.name) !== undefined) {
    required.add('_');
    return { required, produces, hard: new Set(), order: ['_', ...sortedVars(allVars(term))] };
  }
  return { required, produces, hard: new Set(), order: sortedVars(allVars(term)) };
}

function equalFlow(term, produced, cx) {
  const required = new Set();
  const produces = new Set();
  const [a, b] = term.args;
  const flowA = safetyTermFlow(a, produced, cx);
  const flowB = safetyTermFlow(b, produced, cx);
  for (const v of flowA.produces) produces.add(v);
  for (const v of flowB.produces) produces.add(v);
  for (const v of flowA.required) if (!produces.has(v)) required.add(v);
  for (const v of flowB.required) if (!produces.has(v)) required.add(v);
  return { required, produces, hard: new Set(), order: eqOrder(a, b, flowA, flowB, produces) };
}

export function safetyExprFlow(term, produced, cx, inQuery = false) {
  if (isCall(term, 'assign') && term.args.length === 2) return assignFlow(term, produced, cx);
  if (isCall(term, 'eq') && term.args.length === 2) return eqFlow(term, produced, cx);
  if (isCall(term, 'equal') && term.args.length === 2) return equalFlow(term, produced, cx);
  if (term.kind === 'Call') return callFlow(term, produced, cx, inQuery);
  return termFlow(term, produced, cx, inQuery);
}

