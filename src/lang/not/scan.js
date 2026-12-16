// L021-not: the referenced-above refusal of OPA's locals rewrite, for the references the core's locals
// check does not count: inside a negated expression, and for a `some` declaration.

import { CODES, compileErrors } from '../../core/errors.js';
import { collectVars } from './rename.js';
import { displayName, literalRP, termReqNeg } from './safety.js';

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

// A variable referenced in a scope may not be declared below the reference in the same scope, by an
// assignment or a `some`: OPA's locals rewrite refuses it as referenced above. A reference counts
// only when the variable is not already declared or bound in an enclosing scope before this one:
// a reference inside a `not` body to a variable an outer assignment declared is the outer variable,
// and references inside a `not` body or a comprehension are another scope's, which safety refuses
// as unsafe instead. References inside a negated expression and inside an `and`/`or` operand count.
const isAssign = (lit) => lit.kind === 'Expr' && lit.term?.kind === 'Call'
  && ((lit.term.target?.kind === 'builtin' && lit.term.target.name === 'assign') || lit.term.infix === ':=');

function scanNestedBodies(term, tree, outer, early = false) {
  if (term === null || typeof term !== 'object') return;
  if (COMPREHENSIONS.has(term.kind)) {
    scanScope(term.body, tree, outer, early);
    return;
  }
  if (term.kind === 'Call') term.args.forEach((a) => scanNestedBodies(a, tree, outer, early));
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') term.items.forEach((t) => scanNestedBodies(t, tree, outer, early));
  else if (term.kind === 'ObjectTerm') term.entries.flat().forEach((t) => scanNestedBodies(t, tree, outer, early));
  else if (term.kind === 'Ref') term.path.forEach((t) => scanNestedBodies(t, tree, outer, early));
  else if (term.kind === 'Template') term.parts.forEach((t) => scanNestedBodies(t, tree, outer, early));
}

function refsOf(lit, tree, out) {
  for (const mod of lit.with ?? []) for (const v of termReqNeg(mod.value, tree)) out.add(v);
  if (isAssign(lit)) {
    const declared = [];
    collectVars(lit.term.args[0], declared);
    const names = new Set(declared.map((v) => v.name));
    for (const v of termReqNeg(lit.term.args[1], tree)) if (!names.has(v)) out.add(v);
  } else if (lit.kind === 'Expr') {
    for (const v of termReqNeg(lit.term, tree)) out.add(v);
  } else if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
    for (const v of termReqNeg(lit.domain, tree)) out.add(v);
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    for (const side of [lit.left, lit.right]) for (const inner of side) refsOf(inner, tree, out);
  }
}

function declNamesOf(lit) {
  const names = [];
  if (isAssign(lit)) {
    const vars = [];
    collectVars(lit.term.args[0], vars);
    vars.forEach((v) => names.push(v.name));
  } else if (lit.kind === 'Some') lit.vars.forEach((v) => names.push(v.name));
  else if (lit.kind === 'SomeIn') {
    for (const t of [lit.key, lit.value]) {
      const vars = [];
      collectVars(t, vars);
      vars.forEach((v) => names.push(v.name));
    }
  }
  return names;
}

// The enclosing scope as a nested body at `lit` sees it: the names declared or bound by the literals
// before it, over the enclosing scope's own.
function outerAt(body, at, tree, outer) {
  const declared = new Set(outer.declared);
  const bound = new Set(outer.bound);
  for (let i = 0; i < at; i++) {
    declNamesOf(body[i]).forEach((n) => declared.add(n));
    literalRP(body[i], bound, tree).prod.forEach((n) => bound.add(n));
  }
  return { declared, bound };
}

function negRefOf(lit, tree, name) {
  if (lit.negated && lit.kind === 'Expr' && !isAssign(lit)) return termReqNeg(lit.term, tree).has(name);
  if (lit.kind === 'And' || lit.kind === 'Or') {
    return [lit.left, lit.right].some((side) => side.some((inner) => negRefOf(inner, tree, name)));
  }
  return false;
}

function scanScope(body, tree, outer, early = false) {
  const targets = new Set();
  const someTargets = new Set();
  for (const lit of body) {
    declNamesOf(lit).forEach((n) => targets.add(n));
    if (lit.kind === 'Some') lit.vars.forEach((v) => someTargets.add(v.name));
  }
  const referenced = new Set();
  body.forEach((lit, idx) => {
    const refs = new Set();
    refsOf(lit, tree, refs);
    for (const v of refs) {
      const counted = early ? someTargets.has(v) || (targets.has(v) && negRefOf(lit, tree, v)) : targets.has(v);
      if (counted && !outer.declared.has(v) && !outer.bound.has(v)) referenced.add(v);
    }
    for (const name of declNamesOf(lit)) {
      if (referenced.has(name)) {
        throw compileErrors([{ code: CODES.compile, message: `var ${displayName(name)} referenced above` }]);
      }
    }
    if (lit.kind === 'Some') {
      for (const v of lit.vars) {
        if (v.text === '_') throw compileErrors([{ code: CODES.compile, message: 'declared var _ unused' }]);
      }
    }
    const inner = outerAt(body, idx, tree, outer);
    if (lit.kind === 'Not') scanScope(lit.body, tree, inner, early);
    else if (lit.kind === 'Every') {
      const everyOuter = { declared: new Set(inner.declared), bound: new Set(inner.bound) };
      for (const t of [lit.key, lit.value]) {
        const vars = [];
        collectVars(t, vars);
        vars.forEach((v) => { everyOuter.declared.add(v.name); everyOuter.bound.add(v.name); });
      }
      scanScope(lit.body, tree, everyOuter, early);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      scanScope(lit.left, tree, inner, early);
      scanScope(lit.right, tree, inner, early);
    } else if (lit.kind === 'Expr') scanNestedBodies(lit.term, tree, inner, early);
    else if (lit.kind === 'SomeIn') scanNestedBodies(lit.domain, tree, inner, early);
  });
}

function scanProgram(program, tree, early = false) {
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        const args = [];
        for (const arg of link.args ?? []) collectVars(arg, args);
        const names = args.map((v) => v.name);
        scanScope(link.body, tree, { declared: new Set(names), bound: new Set(names) }, early);
      }
    }
  }
  scanScope(program.query, tree, { declared: new Set(), bound: new Set() }, early);
}

/** Refuses a declaration whose variable a reference above it in its scope already used. */
export function checkReferencedAbove(program) {
  scanProgram(program, program.tree);
}

// The same refusal before the modules stage, for the cases its safety refusal would otherwise reach
// first: a `some` variable referenced above it, or a variable a negated expression above its
// declaration referenced, with nothing binding it.
export function checkSomeNegatedRefs(program) {
  scanProgram(program, { children: new Map() }, true);
}
