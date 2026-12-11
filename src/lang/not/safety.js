// L021-not: OPA's safety analysis for the bodies this leaf's constructs appear in, and the reordering that
// follows from it. The compile core checks safety itself inside its modules stage, but it reads a negated
// literal's variables as bound only by the literals before it, and it does not know a `not { … }` body or the
// scope of an `and`/`or` operand. Here a body is analysed the way OPA's reorderBody does it: a literal is
// ready when every variable it needs is bound; it then binds what it produces, and the body is the
// ready literals in the order they become ready. A negated literal needs every variable in it bound outside
// (a wildcard among them is unsafe: `var _ is unsafe`); an operand and a `not` body bind nothing outside.

import { makeTermAnalysis, patternVarsOf } from './terms.js';

const union = (...sets) => new Set(sets.flatMap((s) => [...s]));
const minus = (a, b) => new Set([...a].filter((v) => !b.has(v)));
const subsetOf = (a, b) => [...a].every((v) => b.has(v));

export { patternVarsOf };
export const { termRP, termReqNeg } = makeTermAnalysis(bodyAnalysis);

/** The name a safety error shows for the variable `name`: a wildcard is `_`. */
export const displayName = (name) => (name.startsWith('_$') ? '_' : name);

export function literalRP(lit, bound, tree) {
  let need = new Set();
  let prod = new Set();
  let cross = new Set();
  for (const mod of lit.with ?? []) {
    const sub = termRP(mod.value, bound, tree);
    need = union(need, minus(sub.req, sub.prod));
    prod = union(prod, sub.prod);
    cross = union(cross, sub.cross);
  }
  const inner = union(bound, prod);
  if (lit.negated) {
    return { need: union(need, minus(termReqNeg(lit.term, tree), prod)), prod, cross };
  }
  switch (lit.kind) {
    case 'Expr': {
      const sub = termRP(lit.term, inner, tree);
      return { need: union(need, minus(minus(sub.req, sub.prod), prod)), prod: union(prod, sub.prod), cross: union(cross, sub.cross) };
    }
    case 'SomeIn': {
      const sub = termRP(lit.domain, inner, tree);
      const pv = union(new Set(patternVarsOf(lit.key)), new Set(patternVarsOf(lit.value)));
      return { need: union(need, minus(minus(sub.req, sub.prod), prod)), prod: union(prod, sub.prod, pv), cross: union(cross, sub.cross) };
    }
    case 'Every': {
      const sub = termRP(lit.domain, inner, tree);
      const pv = union(new Set(patternVarsOf(lit.key)), new Set(patternVarsOf(lit.value)));
      const bodyRes = bodyAnalysis(lit.body, union(inner, sub.prod, pv), tree);
      const outside = new Set(bodyRes.requiredOutside);
      return { need: union(need, minus(minus(sub.req, sub.prod), prod), outside), prod: union(prod, sub.prod), cross: union(cross, sub.cross, outside) };
    }
    case 'Not': {
      const outside = new Set(bodyAnalysis(lit.body, inner, tree).requiredOutside);
      return { need: union(need, outside), prod, cross: union(cross, outside) };
    }
    case 'And':
    case 'Or': {
      for (const side of [lit.left, lit.right]) {
        const outside = new Set(bodyAnalysis(side, inner, tree).requiredOutside);
        need = union(need, outside);
        cross = union(cross, outside);
      }
      return { need, prod, cross };
    }
    default: return { need, prod, cross };
  }
}

/** `body` under initially bound `initial`: ready order, names bound at the end, names needed from outside. */
const isAssignLit = (lit) => lit.kind === 'Expr' && lit.term?.kind === 'Call'
  && lit.term.target?.kind === 'builtin' && lit.term.target.name === 'assign';

export function bodyAnalysis(body, initial, tree) {
  const items = body.map((lit, idx) => ({ lit, idx }));
  const remaining = [...items];
  const order = [];
  const produced = new Set();
  const declared = [];
  const declAt = new Map();
  const noteDecl = (name, idx) => { if (!declAt.has(name)) declAt.set(name, idx); };
  for (const { lit, idx } of items) {
    if (lit.kind === 'Some') lit.vars.forEach((v) => noteDecl(v.name, idx));
    else if (isAssignLit(lit)) patternVarsOf(lit.term.args[0]).forEach((v) => noteDecl(v, idx));
    else if (lit.kind === 'SomeIn') {
      patternVarsOf(lit.key).forEach((v) => noteDecl(v, idx));
      patternVarsOf(lit.value).forEach((v) => noteDecl(v, idx));
    }
  }
  // A declared variable (an assignment's, a `some`'s, a `some … in` pattern's) is bound only for literals
  // after its declaration: reordering moves unifications around a declaration, never the declaration
  // before a use of its variable. A scope-crossing need (a comprehension's, a `not` body's, an operand's)
  // is met by a plain producer anywhere, but by a declared variable only after its declaration.
  const boundFor = (idx) => {
    const out = new Set([...initial, ...produced]);
    for (const d of declared) if (d.idx < idx) out.add(d.target);
    return out;
  };
  const crossingFor = (idx) => {
    const out = new Set(initial);
    for (const v of produced) if (!declAt.has(v)) out.add(v);
    for (const v of boundFor(idx)) if (declAt.has(v) && declAt.get(v) < idx) out.add(v);
    return out;
  };
  const ready = ({ lit, idx }) => {
    const rp = literalRP(lit, boundFor(idx), tree);
    return subsetOf(rp.need, boundFor(idx)) && subsetOf(rp.cross, crossingFor(idx));
  };
  for (;;) {
    const at = remaining.findIndex(ready);
    if (at < 0) break;
    const [item] = remaining.splice(at, 1);
    order.push(item.lit);
    const rp = literalRP(item.lit, boundFor(item.idx), tree);
    const declVars = isAssignLit(item.lit) ? new Set(patternVarsOf(item.lit.term.args[0]))
      : item.lit.kind === 'SomeIn' ? union(new Set(patternVarsOf(item.lit.key)), new Set(patternVarsOf(item.lit.value)))
        : new Set();
    for (const v of rp.prod) {
      if (declVars.has(v)) declared.push({ idx: item.idx, target: v });
      else produced.add(v);
    }
  }
  const bound = boundFor(Number.POSITIVE_INFINITY);
  const requiredOutside = [];
  const seen = new Set();
  for (const { lit, idx } of remaining) {
    const rp = literalRP(lit, boundFor(idx), tree);
    const avail = boundFor(idx);
    const crossing = crossingFor(idx);
    for (const v of rp.need) {
      if (!avail.has(v) && !seen.has(v)) { seen.add(v); requiredOutside.push(v); }
    }
    for (const v of rp.cross) {
      if (!crossing.has(v) && !seen.has(v)) { seen.add(v); requiredOutside.push(v); }
    }
  }
  return { bound, order: [...order, ...remaining.map((i) => i.lit)], requiredOutside };
}
