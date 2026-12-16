// Safety for negation (leaf L021-not). OPA binds every variable a negated expression
// mentions outside the negation: a body is reordered so the literals that bind those
// variables (a unification, a ref that iterates, an output argument) run first, and a
// variable nothing outside binds is `var <x> is unsafe`. The compile this leaf lands
// over checks safety in source order inside its modules stage, so it refuses
// `not a = f(1); a = f(2)`; the spelling below gives that check the body reordered as
// OPA reorders it, and the same reorder is applied to the program itself after the
// stages, so evaluation sees the bindings too. A variable declared by `:=`, `some` or
// `some … in` after a negation does not bind the name inside it (the declaration is a
// different local), so only the binding forms above move a negation.
//
// An explicit body (`not { … }`, `not (… or …)`) is an And/Or literal with `negated`
// set, which the compile's own safety check does not look inside; the check at the end
// reports a variable such a body needs that nothing in its rule or query binds.

import { afterStages, onStageError } from '../../core/compile.js';
import { CODES, regoError } from '../../core/errors.js';
import { spelling } from '../../core/respell.js';
import { isNumber, isObject, isSet } from '../../core/value.js';
import { boundByBody, declaredBy, literalRequired, patternVars, producedBy, producedByBody } from './vars.js';

const LITERALS = new Set(['Expr', 'Some', 'SomeIn', 'Every', 'And', 'Or']);

const isBody = (value) => Array.isArray(value) && value.length > 0
  && value.every((item) => item !== null && typeof item === 'object' && LITERALS.has(item.kind) && 'negated' in item);

/** A body with each negation that needs a later binding literal moved behind the rest. */
function reorderBody(body) {
  const boundBefore = new Set();
  const moved = [];
  const kept = [];
  body.forEach((literal, index) => {
    let move = false;
    if (literal.negated) {
      const rest = body.slice(index + 1);
      const known = new Set(boundBefore);
      for (let grew = true; grew;) {
        const size = known.size;
        producedByBody(rest, false, known, known);
        grew = known.size > size;
      }
      const later = producedByBody(rest, true, new Set(), known);
      const declaredLater = new Set();
      rest.forEach((item) => declaredBy(item, declaredLater));
      move = [...literalRequired(literal)].some(
        (name) => later.has(name) && !boundBefore.has(name) && !declaredLater.has(name),
      );
    }
    (move ? moved : kept).push(literal);
    producedBy(literal).forEach((name) => boundBefore.add(name));
  });
  if (moved.length > 0) body.splice(0, body.length, ...kept, ...moved);
}

/** Every body under `value` (a program, a copy of one, a rule) reordered in place. */
function reorderAll(value, seen = new Set()) {
  if (value === null || typeof value !== 'object' || isNumber(value) || isObject(value) || isSet(value)) return;
  if (seen.has(value)) return;
  seen.add(value);
  if (isBody(value)) reorderBody(value);
  const children = Array.isArray(value) ? value : Object.values(value);
  children.forEach((child) => reorderAll(child, seen));
}

/**
 * An explicit body's unsafe variables: a name it needs that the body around it binds
 * nowhere (a binding form anywhere in that body, a declaration before it, a rule's
 * arguments) is OPA's `var <x> is unsafe`, which the compile's own check, blind to
 * the inside of a negated compound, does not report.
 */
function checkTerm(term, bound) {
  if (term === null || typeof term !== 'object' || isNumber(term)) return;
  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    checkBody(term.body, bound);
    return;
  }
  const children = Array.isArray(term) ? term : Object.values(term);
  children.forEach((child) => checkTerm(child, bound));
}

function checkLiteral(literal, bound) {
  if ((literal.kind === 'And' || literal.kind === 'Or') && literal.negated) {
    for (const name of literalRequired(literal)) {
      if (!bound.has(name)) throw regoError(CODES.unsafeVar, `var ${name} is unsafe`);
    }
  }
  if (literal.kind === 'And' || literal.kind === 'Or') {
    checkBody(literal.left, bound);
    checkBody(literal.right, bound);
  } else if (literal.kind === 'Every') {
    const inner = new Set(bound);
    patternVars(literal.key, inner);
    patternVars(literal.value, inner);
    checkTerm(literal.domain, bound);
    checkBody(literal.body, inner);
  } else {
    checkTerm(literal.term ?? literal.domain, bound);
  }
  for (const modifier of literal.with ?? []) checkTerm(modifier.value, bound);
}

function checkBody(body, outer) {
  const needed = new Set();
  body.forEach((literal) => literalRequired(literal, needed));
  const bound = new Set([...outer, ...boundByBody(body, needed)]);
  for (const literal of body) {
    checkLiteral(literal, bound);
    declaredBy(literal, bound);
  }
}

function checkExplicit(program) {
  checkBody(program.query, new Set());
  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        const args = new Set();
        (link.args ?? []).forEach((arg) => patternVars(arg, args));
        checkBody(link.body, args);
        const headBound = new Set([...args, ...boundByBody(link.body)]);
        link.body.forEach((literal) => declaredBy(literal, headBound));
        checkTerm(link.value, headBound);
        checkTerm(link.key, headBound);
      }
    }
  }
}

spelling((program) => reorderAll([program.modules, program.query]));

// A name a negation mentions and a later `:=`/`some` declares is a different local
// inside the negation, so OPA calls it unsafe; the landed declarations stage, which
// runs before safety, reports the later declaration as `referenced above` instead.
// That refusal is safety's to name only when every reference before a declaration
// of the name, in any body of the program, is a negation's: a plain reference
// before its declaration (`x == 1; not x == 2; x := 3`, or the same in another
// rule) is the declarations stage's own error, and renaming it would misname it.
function bodiesOf(value, out = [], seen = new Set()) {
  if (value === null || typeof value !== 'object' || isNumber(value) || isObject(value) || isSet(value)) return out;
  if (seen.has(value)) return out;
  seen.add(value);
  if (isBody(value)) out.push(value);
  const children = Array.isArray(value) ? value : Object.values(value);
  children.forEach((child) => bodiesOf(child, out, seen));
  return out;
}

function referenceKinds(program, name) {
  let negated = false;
  let plain = false;
  for (const body of bodiesOf([program.modules, program.query])) {
    let negatedHere = false;
    let plainHere = false;
    for (const literal of body) {
      if (literalRequired(literal).has(name)) {
        if (literal.negated) negatedHere = true;
        else plainHere = true;
      }
      const declared = new Set();
      declaredBy(literal, declared);
      if (declared.has(name)) {
        if (negatedHere) negated = true;
        if (plainHere) plain = true;
      }
    }
  }
  return { negated, plain };
}

onStageError((stage, error, program) => {
  const name = /^var (.+) referenced above$/.exec(error?.errors?.[0]?.message ?? '')?.[1];
  if (name === undefined || !['locals', 'declarations', 'modules'].includes(stage)) return false;
  const kinds = referenceKinds(program, name);
  if (!kinds.negated || kinds.plain) return false;
  throw regoError(CODES.unsafeVar, `var ${name} is unsafe`);
});

afterStages((program) => {
  reorderAll([program.modules, program.query]);
  checkExplicit(program);
});

