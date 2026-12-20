// The safety reading of a `some`-declared root document for L022-some: `some input` makes `input` a variable,
// and a use of it that nothing in its body binds is OPA's `var input is unsafe`, which the core's safety
// reading never raises, taking `input` and `data` for documents. A name is bound here as OPA's safety stage
// binds one: by an assignment or a unification whose other side is known, by a call's output argument, by
// iterating a ref, or by a `some … in` over a known domain, in any order the body allows.

import { catalogueEntry } from '../../core/catalogue.js';
import { CODES, regoError } from '../../core/errors.js';
import { nodeAt } from '../../core/rule-tree.js';
import { ROOTS, gives, literalNeeds, needs, patternNames } from './terms.js';

const isAssign = (literal) => literal.kind === 'Expr' && literal.term.kind === 'Call'
  && literal.term.target?.name === 'assign' && literal.term.args.length === 2;
const isEq = (literal) => literal.kind === 'Expr' && literal.term.kind === 'Call'
  && literal.term.target?.name === 'eq' && literal.term.args.length === 2;

// The arity of the function or builtin `call` calls, or undefined when it cannot be told.
function arityOf(call, program) {
  if (call.target?.kind === 'builtin') return catalogueEntry(call.target.name)?.arity;
  if (call.target?.kind === 'function') {
    const ruleSet = nodeAt(program.tree, call.target.path)?.rules;
    return ruleSet?.rules[0]?.args?.length ?? ruleSet?.default?.args?.length;
  }
  return undefined;
}

// The names one literal binds, given the `known` names: an assignment's target when its right side is known,
// a unification's pattern side when the other side is, a call's output argument, a ref's iterated variables.
function binds(literal, known, roots, program, out = new Set()) {
  for (const modifier of literal.with ?? []) gives(modifier.value, known, roots, out);
  if (isAssign(literal)) {
    const [, rhs] = literal.term.args;
    gives(rhs, known, roots, out);
    if (needs(rhs, known, roots).size === 0) patternNames(literal.term.args[0]).forEach((name) => out.add(name));
    return out;
  }
  if (isEq(literal)) return unifyBinds(literal, known, roots, program, out);
  if (literal.kind === 'SomeIn') {
    gives(literal.domain, known, roots, out);
    if (needs(literal.domain, known, roots).size === 0) {
      [...patternNames(literal.key), ...patternNames(literal.value)].forEach((name) => out.add(name));
    }
    return out;
  }
  if (literal.kind === 'Every') return gives(literal.domain, known, roots, out);
  if (literal.kind === 'Expr') {
    gives(literal.term, known, roots, out);
    if (literal.term.kind === 'Call') outputBinds(literal.term, known, roots, program, out);
  }
  return out;
}

// A unification binds a pattern side whose other side is known, pair by pair for two arrays.
function unifyBinds(literal, known, roots, program, out) {
  const [a, b] = literal.term.args;
  gives(a, known, roots, out);
  gives(b, known, roots, out);
  if (needs(b, known, roots).size === 0) patternNames(a).forEach((name) => out.add(name));
  if (needs(a, known, roots).size === 0) patternNames(b).forEach((name) => out.add(name));
  if (a.kind === 'ArrayTerm' && b.kind === 'ArrayTerm' && a.items.length === b.items.length) {
    a.items.forEach((item, i) => binds({ kind: 'Expr', term: { ...literal.term, args: [item, b.items[i]] }, with: [] }, known, roots, program, out));
  }
  return out;
}

// A call binds its output argument's pattern when its input arguments are known.
function outputBinds(term, known, roots, program, out) {
  const arity = arityOf(term, program);
  if (arity === undefined || term.args.length !== arity + 1) return;
  if (term.args.slice(0, arity).every((arg) => needs(arg, known, roots).size === 0)) {
    patternNames(term.args[arity]).forEach((name) => out.add(name));
  }
}

export function checkRootSafety(program, scopes) {
  for (const scope of scopes) {
    const declared = new Set();
    for (const literal of scope.body) {
      if (literal.kind === 'Some') literal.vars.forEach((v) => { if (ROOTS.has(v.name)) declared.add(v.name); });
    }
    if (declared.size === 0) continue;
    const known = new Set([...scope.initial].filter((name) => !declared.has(name)));
    for (let grew = true; grew;) {
      grew = false;
      for (const literal of scope.body) {
        for (const name of binds(literal, known, scope.roots, program)) {
          if (!known.has(name)) { known.add(name); grew = true; }
        }
      }
    }
    const wanted = new Set();
    scope.body.forEach((literal) => literalNeeds(literal, known, scope.roots, wanted));
    scope.head.forEach((term) => needs(term, known, scope.roots, wanted));
    for (const name of declared) {
      if (wanted.has(name)) throw regoError(CODES.unsafeVar, `var ${name} is unsafe`);
    }
  }
}

