// The scopes comprehension safety and reordering share: a rule's scope and head, the scope nested in a literal,
// and the walk over a literal's nested scopes that both the unsafe-variable collection (collect.js) and the
// reordering (reorder.js) make, each with its own visit.

import { patternVars } from '../../compiler/modules/safety.js';
import { termSafety } from './safety.js';
import { children } from '../../core/ast-walk.js';
import { nestedScope, nodesVars } from './reads.js';
import { patternSetOf } from './kinds.js';

/** A rule's scope, its body's initial produced variables (its arguments), and its head terms. */
export function ruleScope(rule, tree) {
  const args = rule.args ?? [];
  const initial = [];
  for (const arg of args) patternVars(arg, initial);
  const argsVars = new Set();
  nodesVars(args, argsVars);
  const headTerms = [...rule.ref.path, rule.key, rule.value].filter((term) => term !== null && term !== undefined);
  const headVars = new Set();
  nodesVars(headTerms, headVars);
  for (const name of argsVars) headVars.delete(name);
  const scope = { outsideVars: argsVars, scopeNodes: [...args, ...headTerms, ...rule.body], tree, ruleBody: true, headVars, usageVars: new Set([...headVars, ...argsVars]) };
  return { scope, initial: new Set(initial), headTerms };
}

/** A rule head's safety under its body's produced set: what its key side requires, what a complete
 * rule's value requires, and the produced set with the head's own bindings added. */
export function headSafety(rule, scope, bodyProduced) {
  const produced = new Set(bodyProduced);
  const keyRequired = [];
  for (const seg of rule.ref.path) {
    if (seg.kind === 'Var') keyRequired.push(seg.name);
    else termSafety(seg, produced, keyRequired, scope);
  }
  if (rule.key) termSafety(rule.key, produced, keyRequired, scope);
  const required = [...keyRequired];
  if (rule.value) termSafety(rule.value, produced, required, scope);
  // A head ref's key variables stand before the ref's head variable (`p contains xs[b]` reports b).
  const segVars = [];
  const pushSeg = (name) => {
    if (name !== '_' && !segVars.includes(name)) segVars.push(name);
  };
  const scan = (term) => {
    if (term === null || term === undefined) return;
    if (term.kind === 'Ref') {
      for (const seg of term.path) {
        if (seg.kind === 'Var') pushSeg(seg.name);
        else {
          const vars = [];
          patternVars(seg, vars);
          for (const name of vars) pushSeg(name);
          scan(seg);
        }
      }
      scan(term.head);
      return;
    }
    for (const child of children(term)) scan(child);
  };
  for (const seg of rule.ref.path) scan(seg);
  if (rule.key) scan(rule.key);
  if (rule.value) scan(rule.value);
  const ordered = [...segVars.filter((name) => required.includes(name)), ...required.filter((name) => !segVars.includes(name))];
  const keyOrdered = ordered.filter((name) => keyRequired.includes(name));
  return { required: ordered, keyRequired: keyOrdered, produced };
}

/**
 * Walks the scopes nested in `literal` in source order: its terms' comprehensions, an `every`'s body, an
 * `and`/`or` operand body. `visit.terms(terms, scope, produced)` answers an unsafe variable or null;
 * `visit.body(body, scope, initial)` answers {body, bad}, the body standing in the literal's place.
 */
export function walkLiteral(literal, scope, producedFinal, visit, keyPrefix = []) {
  const withValues = (literal.with ?? []).map((modifier) => modifier.value);
  switch (literal.kind) {
    case 'Expr':
      return visit.terms([literal.term, ...withValues], scope, producedFinal, keyPrefix);
    case 'SomeIn':
      return visit.terms([literal.domain, literal.key, literal.value, ...withValues], scope, producedFinal, keyPrefix);
    case 'Every': {
      const bad = visit.terms([literal.domain, literal.key, literal.value], scope, producedFinal, keyPrefix);
      if (bad !== null) return bad;
      const pattern = patternSetOf(literal);
      const result = visit.body(literal.body, nestedScope(scope, literal.body, pattern),
        new Set([...producedFinal, ...pattern]), [...keyPrefix, 0]);
      literal.body = result.body;
      return result.bad ?? visit.terms(withValues, scope, producedFinal, keyPrefix);
    }
    case 'And':
    case 'Or': {
      let sideIndex = 0;
      for (const side of ['left', 'right']) {
        const result = visit.body(literal[side], nestedScope(scope, literal[side]), producedFinal, [...keyPrefix, sideIndex]);
        sideIndex += 1;
        literal[side] = result.body;
        if (result.bad !== null) return result.bad;
      }
      return visit.terms(withValues, scope, producedFinal, keyPrefix);
    }
    default:
      return visit.terms(withValues, scope, producedFinal, keyPrefix);
  }
}
