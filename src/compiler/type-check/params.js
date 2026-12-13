// L035-type-check: a function parameter's type, from its pattern and from what its bodies
// require of it.

import { catalogueEntry } from '../../core/catalogue.js';
import { typeName } from '../../core/value.js';
import { walkCalls } from './functions.js';
import { indexType, inferTerm } from './infer.js';
import {
  ANY, dynamicObject, isAny, scalar, setOf, staticArray, staticObject, unionOf,
} from './subtype.js';

// The type a parameter pattern itself declares: f([1, x]) takes [number, any].
export function patternType(ctx, term) {
  if (term === null || term === undefined) return ANY;
  switch (term.kind) {
    case 'Var': return ANY;
    case 'Scalar': return scalar(typeName(term.value));
    case 'ArrayTerm': return staticArray(term.items.map((t) => patternType(ctx, t)));
    case 'SetTerm': return setOf(unionOf(term.items.map((t) => patternType(ctx, t))));
    case 'ObjectTerm': {
      if (term.entries.every(([k]) => k.kind === 'Scalar' && typeof k.value === 'string')) {
        return staticObject(term.entries.map(([k, v]) => ({ key: k.value, value: patternType(ctx, v) })));
      }
      return dynamicObject(
        unionOf(term.entries.map(([k]) => patternType(ctx, k))),
        unionOf(term.entries.map(([, v]) => patternType(ctx, v))),
      );
    }
    default: return inferTerm(ctx, term, new Map());
  }
}

// A parameter's type from the declared arguments the bodies pass it straight to, unioned over
// every definition: one definition may require a string of it and another a number. A use in a
// body outside such an argument (a guard like is_number(t) or t > 0) widens it to any, as OPA
// does: the guard, not the call, decides. A parameter matched against a known type by `=`,
// `==` or `in` is constrained outright, guard or no guard.
export function paramConstraints(ctx, signatures, pathKey, defs, arity) {
  const found = Array.from({ length: arity }, () => []);
  const strong = Array.from({ length: arity }, () => []);
  const widened = new Array(arity).fill(false);
  const unconstrained = new Array(arity).fill(false);
  const countVars = (node, name) => {
    if (!node || typeof node !== 'object') return 0;
    let n = node.kind === 'Var' && node.name === name ? 1 : 0;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) for (const item of value) n += countVars(item, name);
      else if (value !== null && typeof value === 'object' && value.kind !== undefined) {
        n += countVars(value, name);
      }
    }
    return n;
  };
  for (const rule of defs) {
    const names = (rule.args ?? []).map((arg) => (arg.kind === 'Var' ? arg.name : null));
    const typed = new Array(arity).fill(0);
    const note = (p, type, inBody) => {
      if (type !== undefined && !isAny(type) && type.kind !== 'never') {
        strong[p].push(type);
        if (inBody) typed[p] += 1;
      }
    };
    const extract = (term, type, inBody) => {
      if (term.kind === 'Var') {
        const p = names.indexOf(term.name);
        if (p >= 0) note(p, type, inBody);
      } else if (term.kind === 'ArrayTerm' && type?.kind === 'array' && type.static !== null
        && type.static.length === term.items.length) {
        term.items.forEach((item, i) => extract(item, type.static[i], inBody));
      } else if (term.kind === 'ObjectTerm' && type?.kind === 'object' && type.static !== null) {
        for (const [k, v] of term.entries) {
          const field = k.kind === 'Scalar'
            ? type.static.find((f) => f.key === k.value) : undefined;
          if (field) extract(v, field.value, inBody);
        }
      }
    };
    const visit = (node, inBody) => {
      if (node.target?.kind !== 'builtin' && node.target?.kind !== 'function') return;
      const name = node.target.kind === 'builtin' ? node.target.name : null;
      if (name === 'eq' || (name === 'equal' && inBody)) {
        extract(node.args[0], inferTerm(ctx, node.args[1], new Map()), inBody);
        extract(node.args[1], inferTerm(ctx, node.args[0], new Map()), inBody);
        return;
      }
      if (name === 'internal.member_2' || name === 'internal.member_3') {
        const domain = inferTerm(ctx, node.args[node.args.length - 1], new Map());
        const elem = indexType(
          { ...ctx, errors: null }, domain, { kind: 'Var', name: '_' }, node, false,
        );
        extract(node.args[node.args.length - 2], elem, inBody);
        if (node.args.length === 3 && node.args[0].kind === 'Var') {
          const p = names.indexOf(node.args[0].name);
          if (p >= 0) {
            const key = domain.kind === 'array' ? scalar('number')
              : domain.kind === 'object' ? (domain.dynamic?.key ?? scalar('string'))
                : domain.kind === 'set' ? domain.of : undefined;
            note(p, key, inBody);
          }
        }
        return;
      }
      const entry = node.target.kind === 'builtin' ? catalogueEntry(node.target.name) : undefined;
      const sig = node.target.kind === 'function'
        ? signatures.get(pathKey(node.target.path)) : undefined;
      const want = entry !== undefined ? entry.decl.args : sig?.params ?? [];
      const result = entry !== undefined ? entry.decl.result : sig?.result;
      node.args.forEach((arg, i) => {
        if (arg.kind !== 'Var') return;
        const p = names.indexOf(arg.name);
        if (p < 0) return;
        const decl = i < want.length ? want[i] : i === want.length ? result : undefined;
        if (decl !== undefined && !isAny(decl)) {
          found[p].push(decl);
          if (inBody) typed[p] += 1;
        }
      });
    };
    const scan = (r) => {
      walkCalls(r.value, (node) => visit(node, false));
      walkCalls(r.key, (node) => visit(node, false));
      walkCalls(r.body, (node) => visit(node, true));
      names.forEach((name, p) => {
        if (name !== null && countVars(r.body, name) > typed[p]) widened[p] = true;
      });
      if (r.else) scan(r.else);
    };
    const before = found.map((ts, p) => ts.length + strong[p].length);
    scan(rule);
    before.forEach((n, p) => {
      if (found[p].length + strong[p].length === n) unconstrained[p] = true;
    });
  }
  return found.map((ts, p) => {
    if (unconstrained[p]) return ANY;
    if (strong[p].length > 0) return unionOf(strong[p]);
    return !widened[p] && ts.length > 0 ? unionOf(ts) : ANY;
  });
}

