// L031-safety, the term-level analysis: what a term or literal binds and what it needs bound first
// (DESIGN.md "Leaves"). safety.js reorders bodies with it.

import { catalogueEntry } from '../../core/catalogue.js';
import { bodyLocalVars } from './produced.js';

const ROOTS = new Set(['data', 'input']);
let tree = null; // the program's rule tree, while analyseProgram runs (function arities)

/** Note the program's rule tree, for function arities. */
export function setTree(value) {
  tree = value;
}
export const free = (name) => !ROOTS.has(name) && !name.includes('$') && name !== '_';

/** The variables a pattern term binds: vars, and vars nested in arrays, sets and object values. */
export function patternVars(term, out = new Set()) {
  if (!term || typeof term !== 'object') return out;
  if (term.kind === 'Var') out.add(term.name);
  else if (term.kind === 'Ref' && term.head.kind === 'Var' && term.path.length === 0) out.add(term.head.name);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) patternVars(item, out);
  } else if (term.kind === 'ObjectTerm') {
    for (const [, v] of term.entries) patternVars(v, out);
  }
  return out;
}

/** The variables bound by iteration in ref paths inside `term` (`input.xs[i]` binds i). */
export function refPathVars(term, out = new Set()) {
  if (!term || typeof term !== 'object') return out;
  if (term.kind === 'Ref') {
    for (const seg of term.path) {
      if (seg.kind === 'Var' && free(seg.name)) out.add(seg.name);
      else refPathVars(seg, out);
    }
    if (term.head.kind !== 'Var') refPathVars(term.head, out);
  } else if (term.kind === 'Call') {
    for (const arg of term.args) refPathVars(arg, out);
  } else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) refPathVars(item, out);
  } else if (term.kind === 'ObjectTerm') {
    for (const [k, v] of term.entries) {
      refPathVars(k, out);
      refPathVars(v, out);
    }
  }
  return out;
}

/** Every variable occurring free in `term`: comprehension locals (bound in its body) are not free. */
export function varsIn(term, out = new Set()) {
  if (!term || typeof term !== 'object') return out;
  switch (term.kind) {
    case 'Var':
      if (free(term.name)) out.add(term.name);
      break;
    case 'Ref':
      if (term.head.kind === 'Var') {
        if (free(term.head.name)) out.add(term.head.name);
      } else varsIn(term.head, out);
      for (const seg of term.path) varsIn(seg, out);
      break;
    case 'Call':
      if (!term.target) varsIn(term.fn, out);
      for (const arg of term.args) varsIn(arg, out);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) varsIn(item, out);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        varsIn(k, out);
        varsIn(v, out);
      }
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') varsIn(part, out);
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': {
      const local = bodyLocalVars(term.body);
      const inner = new Set();
      if (term.term) varsIn(term.term, inner);
      if (term.key) varsIn(term.key, inner);
      if (term.value) varsIn(term.value, inner);
      for (const lit of term.body) varsInLiteral(lit, inner);
      for (const name of inner) if (!local.has(name)) out.add(name);
      break;
    }
    default:
      break;
  }
  return out;
}

export function varsInLiteral(lit, out = new Set()) {
  if (lit.kind === 'Expr') varsIn(lit.term, out);
  else if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
    if (lit.key) varsIn(lit.key, out);
    varsIn(lit.value, out);
    varsIn(lit.domain, out);
    if (lit.body) for (const inner of lit.body) varsInLiteral(inner, out);
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    for (const side of [lit.left, lit.right]) for (const inner of side) varsInLiteral(inner, out);
  }
  for (const m of lit.with ?? []) varsIn(m.value, out);
  return out;
}

/** A call's arity: a builtin's from the catalogue, a function's from its rule set in the tree. */
export function callArity(term) {
  if (term.target?.kind === 'builtin') return catalogueEntry(term.target.name)?.arity;
  if (term.target?.kind === 'function' && tree) {
    let node = tree;
    for (const seg of term.target.path) {
      node = [...node.children.values()].find((child) => child.key === seg);
      if (!node) return undefined;
    }
    const rs = node.rules;
    return rs?.rules[0]?.args?.length ?? rs?.default?.args?.length;
  }
  return undefined;
}

/**
 * What a term needs bound before it runs and what it binds, given `bound`: {req, prod}. A ref with a
 * bound head binds its path vars; `=` binds a side's pattern vars when the other side is safe; a call
 * binds its output argument's pattern vars; `in` binds its pattern when the domain is safe.
 */
export function termSafety(term, bound) {
  const req = new Set();
  const prod = new Set();
  if (!term || typeof term !== 'object') return { req, prod };
  const need = (names) => {
    for (const n of names) if (free(n) && !bound.has(n) && !prod.has(n)) req.add(n);
  };
  const absorb = (sub) => {
    need(sub.req);
    for (const n of sub.prod) prod.add(n);
  };
  switch (term.kind) {
    case 'Var':
      need([term.name]);
      break;
    case 'Ref': {
      let headBound = true;
      if (term.head.kind === 'Var') {
        headBound = ROOTS.has(term.head.name) || bound.has(term.head.name);
        if (!headBound) need([term.head.name]);
      } else absorb(termSafety(term.head, bound));
      for (const seg of term.path) {
        if (seg.kind === 'Var') {
          if (headBound && free(seg.name)) prod.add(seg.name);
          else need([seg.name]);
        } else absorb(termSafety(seg, bound));
      }
      break;
    }
    case 'Call': {
      const name = term.target?.name;
      if (name === 'assign') {
        absorb(termSafety(term.args[1], bound));
        for (const n of patternVars(term.args[0])) prod.add(n);
        break;
      }
      if (name === 'eq') {
        const [a, b] = term.args;
        const sa = termSafety(a, bound);
        const sb = termSafety(b, bound);
        for (const n of [...sa.prod, ...sb.prod]) prod.add(n);
        const patA = patternVars(a);
        const patB = patternVars(b);
        const safe = (side, pat) => [...side.req].every((n) => bound.has(n) || prod.has(n) || pat.has(n));
        if (safe(sb, patA)) for (const n of patA) prod.add(n);
        if (safe(sa, patB)) for (const n of patB) prod.add(n);
        // Unification binds a variable matched against a groundable term, transitively:
        // {"a": x, "b": 2} = {"b": y, "a": 1} binds both, [x, y] = [y, 1] binds both, x = y binds none.
        const groundable = (t) => [...varsIn(t)].every((n) => bound.has(n) || prod.has(n));
        const unify = (u, v) => {
          if (u.kind === 'Var' && free(u.name) && groundable(v)) prod.add(u.name);
          else if (v.kind === 'Var' && free(v.name) && groundable(u)) prod.add(v.name);
          else if (u.kind === 'ArrayTerm' && v.kind === 'ArrayTerm' && u.items.length === v.items.length) {
            u.items.forEach((item, i) => unify(item, v.items[i]));
          } else if (u.kind === 'ObjectTerm' && v.kind === 'ObjectTerm') {
            for (const [k, val] of u.entries) {
              if (k.kind !== 'Scalar') continue;
              const match = v.entries.find(([k2]) => k2.kind === 'Scalar'
                && JSON.stringify(k2.value) === JSON.stringify(k.value));
              if (match) unify(val, match[1]);
            }
          }
        };
        for (let before = -1; before !== prod.size;) {
          before = prod.size;
          unify(a, b);
        }
        need([...sa.req, ...sb.req]);
        break;
      }
      if (name === 'internal.member_2' || name === 'internal.member_3') {
        absorb(termSafety(term.args[term.args.length - 1], bound));
        for (const arg of term.args.slice(0, -1)) {
          for (const n of refPathVars(arg)) prod.add(n);
          need([...varsIn(arg)].filter((n) => !prod.has(n)));
        }
        break;
      }
      const arity = callArity(term);
      const output = arity !== undefined && term.args.length === arity + 1 ? arity : -1;
      term.args.forEach((arg, i) => {
        if (i === output) {
          for (const n of patternVars(arg)) prod.add(n);
          for (const n of refPathVars(arg)) prod.add(n);
          need([...varsIn(arg)].filter((n) => !prod.has(n)));
        } else absorb(termSafety(arg, bound));
      });
      break;
    }
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) absorb(termSafety(item, bound));
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        absorb(termSafety(k, bound));
        absorb(termSafety(v, bound));
      }
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') need(varsIn(part));
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      need(varsIn(term));
      break;
    default:
      break;
  }
  for (const n of prod) req.delete(n);
  return { req, prod };
}

