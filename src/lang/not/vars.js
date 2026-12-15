// Variable analysis for L021-not: which variables a literal needs bound before it runs and which it binds, in the
// terms OPA's safety stage uses. It drives three things: reordering a body that holds a negated literal (OPA
// defers a literal whose variables are not yet bound to a later pass over the body, so `not a = f(1); a = f(2)`
// runs the binding first), spelling a `not { … }` block for the compile checks that do not know the construct,
// and the `var x referenced above` error of a negated reference to a local declared later in the same body.

import { patternNames } from '../../core/ast.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { nodeAt } from '../../core/rule-tree.js';
import { hoistedTerms } from './hoist.js';

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const ROOTS = new Set(['data', 'input']);

export const isWildcard = (name) => name.startsWith('_$') || name === '_';
export const union = (...sets) => new Set(sets.flatMap((set) => [...set]));
export const minus = (set, other) => new Set([...set].filter((name) => !other.has(name)));
export const patternsOf = (term) => new Set(patternNames(term).filter((name) => !isWildcard(name)));

const isCall = (term, name) => term?.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === name;
const isAssign = (lit) => lit.kind === 'Expr' && isCall(lit.term, 'assign');
export const isNegated = (lit) => lit.negated === true;

/** The names a literal declares: a `:=` target, a `some` variable, a `some … in` pattern. */
export function declaredBy(lit) {
  if (lit.kind === 'Some') return new Set(lit.vars.map((v) => v.name).filter((name) => !isWildcard(name)));
  if (lit.kind === 'SomeIn') return union(patternsOf(lit.key ?? lit.value), patternsOf(lit.value));
  return isAssign(lit) && !lit.negated ? patternsOf(lit.term.args[0]) : new Set();
}

export const declaredInBody = (body) => union(...body.map(declaredBy));

function callArity(call, tree) {
  if (call.target?.kind === 'builtin') return catalogueEntry(call.target.name)?.arity;
  if (call.target?.kind === 'function' && tree) {
    const rules = nodeAt(tree, call.target.path)?.rules;
    return rules?.rules[0]?.args?.length ?? rules?.default?.args?.length;
  }
  return undefined;
}

// The variables evaluating `term` binds: a ref's variable segments over a bound head, a call's output pattern,
// and whatever its parts bind. A comprehension binds nothing outside itself.
export function producedByTerm(term, produced, tree) {
  if (!term || typeof term !== 'object') return new Set();
  switch (term.kind) {
    case 'Ref': {
      const head = term.head;
      const fromHead = head.kind === 'Var' ? new Set() : producedByTerm(head, produced, tree);
      const headBound = head.kind !== 'Var' || ROOTS.has(head.name) || produced.has(head.name);
      const out = new Set(fromHead);
      for (const seg of term.path) {
        if (seg.kind === 'Var' && headBound && !isWildcard(seg.name)) out.add(seg.name);
        for (const name of producedByTerm(seg, union(produced, out), tree)) out.add(name);
      }
      return out;
    }
    case 'Call': {
      const out = union(...term.args.map((arg) => producedByTerm(arg, produced, tree)));
      const arity = callArity(term, tree);
      if (arity !== undefined && term.args.length === arity + 1) {
        for (const name of patternsOf(term.args[arity])) out.add(name);
      }
      return out;
    }
    case 'ArrayTerm':
    case 'SetTerm':
      return union(...term.items.map((item) => producedByTerm(item, produced, tree)));
    case 'ObjectTerm':
      return union(...term.entries.flatMap(([k, v]) => [producedByTerm(k, produced, tree),
        producedByTerm(v, produced, tree)]));
    case 'Template':
      return union(...term.parts.filter((part) => typeof part !== 'string')
        .map((part) => producedByTerm(part, produced, tree)));
    default:
      return new Set();
  }
}

// The free variables of `term`: those it reads that `bound` does not already bind. A comprehension's own
// declarations and bindings bind inside it; what its body still needs is free in the term.
export function freeInTerm(term, bound, tree) {
  if (!term || typeof term !== 'object') return new Set();
  switch (term.kind) {
    case 'Var':
      return bound.has(term.name) || isWildcard(term.name) ? new Set() : new Set([term.name]);
    case 'Ref': {
      const head = term.head;
      const out = head.kind === 'Var'
        ? (ROOTS.has(head.name) || bound.has(head.name) || isWildcard(head.name) ? new Set() : new Set([head.name]))
        : freeInTerm(head, bound, tree);
      for (const seg of term.path) for (const name of freeInTerm(seg, bound, tree)) out.add(name);
      return out;
    }
    case 'Call':
      return union(...term.args.map((arg) => freeInTerm(arg, bound, tree)));
    case 'ArrayTerm':
    case 'SetTerm':
      return union(...term.items.map((item) => freeInTerm(item, bound, tree)));
    case 'ObjectTerm':
      return union(...term.entries.flatMap(([k, v]) => [freeInTerm(k, bound, tree), freeInTerm(v, bound, tree)]));
    case 'Template':
      return union(...term.parts.filter((part) => typeof part !== 'string')
        .map((part) => freeInTerm(part, bound, tree)));
    default:
      break;
  }
  if (COMPREHENSIONS.has(term.kind)) {
    const inner = union(bound, declaredInBody(term.body), producedInBody(term.body, bound, tree));
    const heads = [term.term, term.key, term.value].filter((head) => head);
    return union(freeInBody(term.body, bound, tree),
      ...heads.map((head) => freeInTerm(head, inner, tree)));
  }
  return new Set();
}

function freeInLiteral(lit, bound, tree) {
  const fromWith = union(...(lit.with ?? []).map((mod) => freeInTerm(mod.value, bound, tree)));
  switch (lit.kind) {
    case 'Expr': {
      if (!lit.negated) return union(fromWith, freeInTerm(lit.term, bound, tree));
      const hoisted = union(...hoistedTerms(lit.term).map((sub) => producedByTerm(sub, bound, tree)));
      return union(fromWith, minus(freeInTerm(lit.term, bound, tree), hoisted));
    }
    case 'Some':
      return fromWith;
    case 'SomeIn': {
      const pattern = union(patternsOf(lit.key ?? lit.value), patternsOf(lit.value));
      const parts = [lit.key, lit.value].filter((part) => part);
      return union(fromWith, freeInTerm(lit.domain, bound, tree),
        ...parts.map((part) => minus(freeInTerm(part, bound, tree), pattern)));
    }
    case 'Every': {
      const pattern = union(patternsOf(lit.key ?? lit.value), patternsOf(lit.value));
      return union(fromWith, freeInTerm(lit.domain, bound, tree), freeInBody(lit.body, union(bound, pattern), tree));
    }
    case 'And':
    case 'Or':
      return union(fromWith, freeInBody(lit.left, bound, tree), freeInBody(lit.right, bound, tree));
    case 'Not':
      return union(fromWith, freeInBody(lit.body, bound, tree));
    default:
      return fromWith;
  }
}

// The variables `body` needs from outside: free in some literal and neither declared nor bound in the body.
function freeInBody(body, bound, tree) {
  const inner = union(bound, declaredInBody(body), producedInBody(body, bound, tree));
  return union(...body.map((lit) => freeInLiteral(lit, inner, tree)));
}

// A unification binds a side's pattern when the other side reads nothing unbound beyond that pattern.
function producedByEq(call, produced, tree) {
  const [a, b] = call.args;
  const out = union(producedByTerm(a, produced, tree), producedByTerm(b, produced, tree));
  for (const [side, other] of [[a, b], [b, a]]) {
    const pattern = patternsOf(side);
    const needed = minus(freeInTerm(other, union(produced, out), tree), pattern);
    if (needed.size === 0) for (const name of pattern) out.add(name);
  }
  return out;
}

function producedByLiteral(lit, produced, tree) {
  const fromWith = union(...(lit.with ?? []).map((mod) => producedByTerm(mod.value, produced, tree)));
  if (isNegated(lit)) return fromWith;
  switch (lit.kind) {
    case 'Expr': {
      const { term } = lit;
      if (isCall(term, 'assign')) {
        return union(fromWith, patternsOf(term.args[0]), producedByTerm(term.args[1], produced, tree));
      }
      if (isCall(term, 'eq')) return union(fromWith, producedByEq(term, produced, tree));
      if (isCall(term, 'internal.member_2') || isCall(term, 'internal.member_3')) {
        const domain = term.args[term.args.length - 1];
        const pattern = union(...term.args.slice(0, -1).map(patternsOf));
        const bound = freeInTerm(domain, produced, tree).size === 0 ? pattern : new Set();
        return union(fromWith, bound, producedByTerm(domain, produced, tree));
      }
      return union(fromWith, producedByTerm(term, produced, tree));
    }
    case 'SomeIn':
      return union(fromWith, patternsOf(lit.key ?? lit.value), patternsOf(lit.value),
        producedByTerm(lit.domain, produced, tree));
    case 'Every':
      return union(fromWith, producedByTerm(lit.domain, produced, tree));
    case 'And':
    case 'Or':
      return union(fromWith, producedInBody(lit.left, produced, tree), producedInBody(lit.right, produced, tree));
    default:
      return fromWith;
  }
}

// Every variable the literals of `body` bind, taken to a fixed point so a binding chain in any order counts.
export function producedInBody(body, initial, tree) {
  let produced = new Set(initial);
  for (let pass = 0; pass <= body.length; pass += 1) {
    const next = union(produced, ...body.map((lit) => producedByLiteral(lit, produced, tree)));
    if (next.size === produced.size) return minus(next, initial);
    produced = next;
  }
  return minus(produced, initial);
}

// The variables that must be bound before `lit` can run, given `produced` already bound. A negated literal
// binds nothing, so everything free in it must come from outside; another literal may bind its own.
function neededBy(lit, produced, tree) {
  if (isNegated(lit)) return freeInLiteral(lit, produced, tree);
  const own = union(producedByLiteral(lit, produced, tree), declaredBy(lit));
  return minus(freeInLiteral(lit, produced, tree), own);
}

// OPA's safety reordering, for a body holding a negated literal: pass over the body, taking each literal whose
// variables are bound and deferring the rest to the next pass. A body with no negation is left as written.
export function reorderBody(body, initial, tree) {
  if (!body.some(isNegated)) return;
  let remaining = [...body];
  let produced = new Set(initial);
  const out = [];
  while (remaining.length > 0) {
    const deferred = [];
    let progress = false;
    for (const lit of remaining) {
      if (neededBy(lit, produced, tree).size === 0) {
        out.push(lit);
        produced = union(produced, producedByLiteral(lit, produced, tree));
        progress = true;
      } else deferred.push(lit);
    }
    remaining = deferred;
    if (!progress) break;
  }
  body.splice(0, body.length, ...out, ...remaining);
}

