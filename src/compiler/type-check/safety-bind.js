// The safety stage's analysis (L035-type-check): OPA's safety stage reorders each body
// so a variable a later literal produces is safe, an eq or call produces its pattern
// variables only when the rest is safe, and an assign pattern binds only when it can
// match the other side's shape. The unsafe variables are reported in OPA's order: a
// literal's produced-side variables before its required ones, literals in source order,
// a rule's head before its body.


import { keyOf } from '../../core/value.js';
import { groundValue } from './types.js';
import { allVars, patternVarsOf, safetyTermFlow, sortedVars } from './safety-terms.js';
import { isCall, patternVars } from './reorder.js';

function patternPositionVars(term, known, cx) {
  switch (term.kind) {
    case 'Var':
      return [term.name];
    case 'ArrayTerm':
    case 'SetTerm':
      return term.items.flatMap((item) => patternPositionVars(item, known, cx));
    case 'ObjectTerm':
      return term.entries.flatMap(([k, v]) => [...patternPositionVars(k, known, cx), ...patternPositionVars(v, known, cx)]);
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': {
      const inner = cx.safetyBody(term.body, known, cx);
      const terms = term.kind === 'ObjectCompr' ? [term.key, term.value] : [term.term];
      const termVars = terms.flatMap((t) => allVars(t)).filter((v) => !inner.produced.has(v));
      return [...inner.unsafe, ...termVars];
    }
    case 'Call':
    case 'Ref':
    case 'Template':
      return allVars(term);
    default:
      return [];
  }
}

// The variables matching `pattern` against `term` binds, given the variables in `known`:
// a variable binds when the term facing it is groundable, an array's elements bind
// against their counterparts, an object's values against the same key's.
export function bindVars(pattern, term, known, cx) {
  const out = new Set();
  const groundable = (t) => allVars(t).every((v) => known.has(v));
  const walk = (p, t) => {
    if (p.kind === 'Var') {
      if (patternPositionVars(t, known, cx).every((v) => known.has(v))) out.add(p.name);
    } else if (p.kind === 'ArrayTerm' && t.kind === 'ArrayTerm') {
      if (p.items.length === t.items.length) p.items.forEach((item, i) => walk(item, t.items[i]));
    } else if (p.kind === 'ObjectTerm' && t.kind === 'ObjectTerm') {
      for (const [k, v] of p.entries) {
        const key = groundValue(k);
        const entry = t.entries.find(([tk]) => {
          const tv = groundValue(tk);
          return key !== undefined && tv !== undefined ? keyOf(tv) === keyOf(key) : tk.kind === 'Var' && k.kind === 'Var' && tk.name === k.name;
        });
        if (entry !== undefined) walk(v, entry[1]);
        else if (groundable(t)) for (const name of patternVars(v)) out.add(name);
      }
    } else if (p.kind === 'ArrayTerm' || p.kind === 'ObjectTerm' || p.kind === 'SetTerm') {
      if (groundable(t)) for (const name of patternVars(p)) out.add(name);
    }
  };
  walk(pattern, term);
  return out;
}

// OPA's unsafe-variable order for an eq: a variable facing a call comes first (the call's
// output); a variable facing a composite reports after the composite's required variables
// and among its pattern variables; a variable facing a ref or a variable reports in
// alphabetical order with it; two non-variable sides report alphabetically.
export function eqOrder(a, b, flowA, flowB, produces) {
  const varSide = a.kind === 'Var' ? [a, b, flowB] : b.kind === 'Var' ? [b, a, flowA] : null;
  if (varSide !== null) {
    const [v, other, otherFlow] = varSide;
    if (other.kind === 'Call') {
      const main = [];
      const heads = [];
      const deferred = [];
      for (const arg of other.args) {
        if (arg.kind === 'Call') deferred.push(...sortedVars(allVars(arg)));
        else if (arg.kind === 'Ref' && arg.head.kind === 'Var' && arg.head.name !== 'data' && arg.head.name !== 'input') {
          heads.push(arg.head.name);
          for (const seg of arg.path) main.push(...allVars(seg));
        } else main.push(...allVars(arg));
      }
      const groups = [...sortedVars(main), ...sortedVars(heads), ...deferred];
      return a.kind === 'Var' ? [v.name, ...groups] : [...sortedVars(main), v.name, ...sortedVars(heads), ...deferred];
    }
    if (other.kind === 'Var' || other.kind === 'Ref' || other.kind === 'Template') {
      return sortedVars([...allVars(a), ...allVars(b)]);
    }
    const patVars = new Set(patternVars(other));
    const required = sortedVars([...otherFlow.required].filter((x) => !produces.has(x) && !patVars.has(x)));
    const pattern = sortedVars([v.name, ...patVars, ...otherFlow.produces]);
    return [...required, ...pattern];
  }
  return sortedVars([...allVars(a), ...allVars(b)]);
}

export function memberOrder(term, inQuery) {
  const arity = term.target.name === 'internal.member_3' ? 3 : 2;
  const domain = term.args[arity - 1];
  const elem = term.args[arity - 2];
  const key = arity === 3 ? term.args[0] : null;
  const outVars = term.args.length === arity + 1 ? sortedVars(patternVars(term.args[arity])) : [];
  const elemVars = sortedVars([...allVars(elem), ...(key ? allVars(key) : [])]);
  const domainVars = sortedVars(allVars(domain));
  if (!inQuery) {
    if (domain.kind === 'Ref' || domain.kind === 'Var') {
      return [...outVars, ...sortedVars([...elemVars, ...domainVars])];
    }
    return [...outVars, ...elemVars, ...domainVars];
  }
  if (arity === 3) return ['_', ...elemVars, ...domainVars];
  if (domain.kind === 'Ref' && domain.head.kind === 'Var' && domain.head.name !== 'data' && domain.head.name !== 'input') {
    const nonHead = [...elemVars, ...domainVars].some((v) => v !== domain.head.name);
    return nonHead ? [...sortedVars([...elemVars, ...domainVars]), '_'] : [...elemVars, ...domainVars];
  }
  if (domain.kind === 'Ref' || domain.kind === 'Var') return [...sortedVars([...elemVars, ...domainVars]), '_'];
  if (domain.kind === 'ArrayTerm' || domain.kind === 'SetTerm' || domain.kind === 'ObjectTerm' || domain.kind === 'Scalar') {
    return [...elemVars, '_', ...domainVars];
  }
  return ['_', ...elemVars, ...domainVars];
}

export function safetyEveryFlow(lit, produced, cx, inQuery = false) {
  const required = new Set();
  const produces = new Set();
  const domFlow = safetyTermFlow(lit.domain, produced, cx);
  for (const v of domFlow.required) required.add(v);
  for (const v of domFlow.produces) produces.add(v);
  const domSafe = [...domFlow.required].every((v) => produced.has(v));
  const innerInit = new Set(produced);
  if (domSafe) for (const v of patternVarsOf(lit)) innerInit.add(v);
  const inner = cx.safetyBody(lit.body, innerInit, cx, inQuery);
  for (const v of inner.unsafe) required.add(v);
  if (!domSafe) for (const v of patternVarsOf(lit)) required.add(v);
  const order = [...sortedVars(patternVarsOf(lit)), ...sortedVars(allVars(lit.domain)), ...inner.unsafe];
  return { required, produces, order };
}

export function safetyOrFlow(lit, produced, cx, inQuery = false) {
  const required = new Set();
  const produces = new Set();
  const sides = [lit.left, lit.right].map((side) => cx.safetyBody(side, produced, cx, inQuery));
  for (const side of sides) for (const v of side.unsafe) required.add(v);
  for (const v of sides[0].produced) {
    if (!produced.has(v) && sides[1].produced.has(v)) produces.add(v);
  }
  const order = [...sides[0].unsafe, ...sides[1].unsafe];
  return { required, produces, order };
}

export function isAssignExpr(lit) {
  return lit.kind === 'Expr' && isCall(lit.term, 'assign') && lit.term.args.length === 2 && !lit.negated;
}

