// L021-not: what a term needs and binds, for the safety analysis (not/safety.js): the variables a term
// uses in requiring positions and the ones it binds — a ref with a safe head binds its keys' pattern
// variables, a unification binds a pattern whose other side is ground, a call binds its output
// argument's pattern variables — and the variables a negated expression needs bound outside it. The
// body analysis is handed in, since a comprehension's needs are its body's.

import { treeNodeAt } from '../../compiler/modules.js';
import { patternVars } from '../../compiler/modules/safety.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { keyOf } from '../../core/value.js';

const ROOTS = new Set(['data', 'input']);
const empty = () => ({ req: new Set(), prod: new Set(), cross: new Set() });
const union = (...sets) => new Set(sets.flatMap((s) => [...s]));
const minus = (a, b) => new Set([...a].filter((v) => !b.has(v)));
const subsetOf = (a, b) => [...a].every((v) => b.has(v));

export function patternVarsOf(term) {
  if (term === null || term === undefined) return [];
  const out = [];
  patternVars(term, out);
  return out;
}

export function makeTermAnalysis(bodyAnalysis) {
  function callArity(term, name, tree) {
    if (name !== null) return catalogueEntry(name)?.arity;
    if (term.target?.kind !== 'function') return undefined;
    const rs = treeNodeAt(tree, term.target.path)?.rules;
    return rs?.rules[0]?.args?.length ?? rs?.default?.args?.length;
  }


  function refRP(term, bound, tree) {
    let req = new Set();
    let cross = new Set();
    let prod = new Set();
    let headSafe;
    const head = term.head;
    if (head.kind === 'Var') {
      headSafe = ROOTS.has(head.name) || bound.has(head.name);
      if (!ROOTS.has(head.name)) req.add(head.name);
    } else {
      const sub = termRP(head, bound, tree);
      req = union(req, sub.req);
      prod = union(prod, sub.prod);
      cross = union(cross, sub.cross);
      headSafe = subsetOf(minus(sub.req, sub.prod), bound);
    }
    for (const seg of term.path) {
      const sub = termRP(seg, bound, tree);
      cross = union(cross, sub.cross);
      const pv = new Set(patternVarsOf(seg));
      if (headSafe) {
        prod = union(prod, pv, sub.prod);
        req = union(req, minus(sub.req, pv));
      } else {
        prod = union(prod, sub.prod);
        req = union(req, sub.req);
      }
    }
    return { req, prod, cross };
  }

  // The pairs a unification of two patterns of one shape comes down to, as OPA's safety check reads one.
  function eqPairs(a, b, out) {
    if (a.kind === 'ArrayTerm' && b.kind === 'ArrayTerm' && a.items.length === b.items.length) {
      a.items.forEach((item, i) => eqPairs(item, b.items[i], out));
    } else if (a.kind === 'ObjectTerm' && b.kind === 'ObjectTerm' && a.entries.length === b.entries.length
      && a.entries.every(([k]) => k.kind === 'Scalar') && b.entries.every(([k]) => k.kind === 'Scalar')) {
      const right = new Map(b.entries.map(([k, v]) => [keyOf(k.value), v]));
      if (a.entries.every(([k]) => right.has(keyOf(k.value)))) {
        for (const [k, v] of a.entries) eqPairs(v, right.get(keyOf(k.value)), out);
      } else out.push([a, b]);
    } else out.push([a, b]);
    return out;
  }

  function eqRP(term, bound, tree) {
    const infos = eqPairs(term.args[0], term.args[1], []).map(([x, y]) => ({
      X: termRP(x, bound, tree), Y: termRP(y, bound, tree),
      patX: patternVarsOf(x), patY: patternVarsOf(y),
    }));
    let req = new Set();
    let cross = new Set();
    const prod = new Set();
    for (const info of infos) {
      req = union(req, info.X.req, info.Y.req);
      cross = union(cross, info.X.cross, info.Y.cross);
      info.X.prod.forEach((v) => prod.add(v));
      info.Y.prod.forEach((v) => prod.add(v));
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const info of infos) {
        const knownX = subsetOf(minus(info.X.req, info.X.prod), union(bound, prod));
        const knownY = subsetOf(minus(info.Y.req, info.Y.prod), union(bound, prod));
        const bind = (pat) => pat.forEach((v) => {
          if (!prod.has(v)) {
            prod.add(v);
            changed = true;
          }
        });
        if (knownX) bind(info.patY);
        if (knownY) bind(info.patX);
      }
    }
    return { req, prod, cross };
  }

  function callRP(term, bound, tree) {
    const name = term.target?.kind === 'builtin' ? term.target.name : null;
    if (name === 'assign' && term.args.length === 2) {
      const rhs = termRP(term.args[1], bound, tree);
      const lhs = termRP(term.args[0], bound, tree);
      const pv = new Set(patternVarsOf(term.args[0]));
      return { req: union(rhs.req, minus(lhs.req, pv)), prod: union(rhs.prod, pv), cross: union(rhs.cross, lhs.cross) };
    }
    if (name === 'eq' && term.args.length === 2) return eqRP(term, bound, tree);
    let req = new Set();
    let prod = new Set();
    let cross = new Set();
    const arity = callArity(term, name, tree);
    const hasOut = arity !== undefined && term.args.length === arity + 1;
    const inputs = hasOut ? term.args.slice(0, arity) : term.args;
    for (const arg of inputs) {
      const sub = termRP(arg, bound, tree);
      req = union(req, sub.req);
      prod = union(prod, sub.prod);
      cross = union(cross, sub.cross);
    }
    if (hasOut) {
      const out = term.args[arity];
      const sub = termRP(out, bound, tree);
      const pv = new Set(patternVarsOf(out));
      req = union(req, minus(sub.req, pv));
      prod = union(prod, pv);
      cross = union(cross, sub.cross);
    }
    return { req, prod, cross };
  }

  function partsRP(parts, bound, tree) {
    let out = empty();
    for (const part of parts) {
      const sub = termRP(part, bound, tree);
      out = { req: union(out.req, sub.req), prod: union(out.prod, sub.prod), cross: union(out.cross, sub.cross) };
    }
    return out;
  }

  function comprRP(headTerms, body, bound, tree) {
    const bodyRes = bodyAnalysis(body, bound, tree);
    let req = new Set(bodyRes.requiredOutside);
    for (const head of headTerms) {
      const sub = termRP(head, bodyRes.bound, tree);
      req = union(req, minus(minus(sub.req, sub.prod), bodyRes.bound));
    }
    return { req, prod: new Set(), cross: new Set(req) };
  }

  // The variables `term` uses in requiring positions (`req`) and the ones it binds (`prod`): a ref with a safe
  // head binds its keys' pattern variables, a unification binds a pattern whose other side is ground, a call
  // binds its output argument's pattern variables.
  function termRP(term, bound, tree) {
    if (term === null || term === undefined) return empty();
    switch (term.kind) {
      case 'Var': return { req: new Set([term.name]), prod: new Set(), cross: new Set() };
      case 'Scalar': return empty();
      case 'Ref': return refRP(term, bound, tree);
      case 'Call': return callRP(term, bound, tree);
      case 'ArrayTerm':
      case 'SetTerm': return partsRP(term.items, bound, tree);
      case 'ObjectTerm': return partsRP(term.entries.flat(), bound, tree);
      case 'ArrayCompr':
      case 'SetCompr': return comprRP([term.term], term.body, bound, tree);
      case 'ObjectCompr': return comprRP([term.key, term.value], term.body, bound, tree);
      case 'Template': return partsRP(term.parts.filter((part) => typeof part !== 'string'), bound, tree);
      default: return empty();
    }
  }


  // The terms directly under `term` whose variables a negated expression needs bound outside: a call's
  // arguments, a ref's head (unless it is a root document) and keys, a composite's parts.
  function negChildren(term) {
    switch (term.kind) {
      case 'Ref': {
        const head = term.head.kind === 'Var' && ROOTS.has(term.head.name) ? [] : [term.head];
        return [...head, ...term.path];
      }
      case 'Call': return term.args;
      case 'ArrayTerm':
      case 'SetTerm': return term.items;
      case 'ObjectTerm': return term.entries.flat();
      case 'Template': return term.parts.filter((part) => typeof part !== 'string');
      default: return [];
    }
  }

  function comprReqNeg(term, tree) {
    const heads = term.kind === 'ObjectCompr' ? [term.key, term.value] : [term.term];
    const bodyRes = bodyAnalysis(term.body, new Set(), tree);
    let out = new Set(bodyRes.requiredOutside);
    for (const head of heads) out = union(out, minus(termReqNeg(head, tree), bodyRes.bound));
    return out;
  }

  // The variables that must be bound outside a negated expression holding `term`: every variable in it, save
  // the ones a comprehension inside it binds for itself.
  function termReqNeg(term, tree) {
    if (term === null || term === undefined) return new Set();
    if (term.kind === 'Var') return new Set([term.name]);
    if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
      return comprReqNeg(term, tree);
    }
    let out = new Set();
    for (const child of negChildren(term)) out = union(out, termReqNeg(child, tree));
    return out;
  }

  // What `lit` needs bound before it can run (`need`) and what it binds (`prod`), under `bound`.

  return { termRP, termReqNeg };
}
