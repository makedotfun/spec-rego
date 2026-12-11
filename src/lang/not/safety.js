// L021-not: the safety side of negation (DESIGN.md "Compile stages", core/respell.js).
//
// OPA reorders a body so every variable is bound before it is used, and a variable a negated
// literal needs may be bound by a later literal of the same body. The seed's check reads a body
// once from the top, so it calls such a variable unsafe. This leaf's spelling moves a negated
// literal after the literals that bind what it needs, which is how OPA's own check reads the
// body; the same move is applied to the program itself once the stages have passed, so the
// evaluation sees the binders first too.
//
// The check the seed's safety does not know is a negated `and`/`or`: its variables must be
// bound outside the negation, as a negated expression's must. A negated `and`/`or` is spelled
// as its sides negated one by one for the check alone, which asks exactly that of each side.

import { compileErrors } from '../../core/errors.js';
import { acceptsRespelled, copyOf } from '../../core/respell.js';
import { checkUnsafe, patternVars } from '../../compiler/modules/safety.js';
import { isNumber } from '../../core/value.js';

const ROOTS = new Set(['data', 'input']);

// Every variable name the term mentions.
function varNames(term, out = new Set()) {
  if (Array.isArray(term)) {
    for (const item of term) varNames(item, out);
    return out;
  }
  if (term === null || typeof term !== 'object' || isNumber(term)) return out;
  if (term.kind === 'Var') {
    out.add(term.name);
    return out;
  }
  for (const value of Object.values(term)) varNames(value, out);
  return out;
}

// The variables the literal needs bound before it: every variable its term mentions, but not
// the roots, the blank, or a wildcard.
function requiredVars(literal) {
  const out = new Set();
  for (const name of varNames(literal.term ?? literal)) {
    if (!ROOTS.has(name) && name !== '_' && !name.startsWith('$')) out.add(name);
  }
  return out;
}

// The variables the literal binds for the literals after it. An assignment binds its pattern,
// an equality binds the patterns of both sides, a ref literal binds the variables of its
// segments, a call binds its output argument. A negated literal binds nothing.
export function producedVars(literal) {
  const out = [];
  if (literal.negated) return new Set(out);
  if (literal.kind === 'SomeIn') {
    if (literal.key) patternVars(literal.key, out);
    patternVars(literal.value, out);
    return new Set(out);
  }
  if (literal.kind === 'And') {
    for (const side of [...literal.left, ...literal.right]) {
      for (const v of producedVars(side)) out.push(v);
    }
    return new Set(out);
  }
  if (literal.kind === 'Or') {
    const sides = [...literal.left, ...literal.right].map((side) => producedVars(side));
    return new Set(sides[0] ? [...sides[0]].filter((v) => sides.every((s) => s.has(v))) : []);
  }
  if (literal.kind !== 'Expr' || literal.term?.kind !== 'Call') {
    if (literal.kind === 'Expr' && literal.term?.kind === 'Ref') {
      for (const seg of literal.term.path) if (seg.kind === 'Var') out.push(seg.name);
    }
    return new Set(out);
  }
  const call = literal.term;
  const name = call.target?.kind === 'builtin' ? call.target.name : null;
  if (name === 'assign') patternVars(call.args[0], out);
  else if (name === 'eq') {
    patternVars(call.args[0], out);
    patternVars(call.args[1], out);
  } else if (call.args.length >= 2) {
    patternVars(call.args[call.args.length - 1], out);
  }
  return new Set(out);
}

// The bodies a literal holds: a block's, an `every`'s, an `and`/`or`'s sides.
function nestedBodies(literal) {
  if (literal.kind === 'Not' || literal.kind === 'Every') return [literal.body];
  if (literal.kind === 'And' || literal.kind === 'Or') return [literal.left, literal.right];
  return [];
}

// Move each negated literal of `body` after the last literal that binds a variable it needs,
// when such a literal stands later in the same body. Nested bodies are reordered with what
// the literals before them bind.
function reorderBody(body, initial) {
  const produced = new Set(initial);
  for (;;) {
    let moved = false;
    produced.clear();
    for (const v of initial) produced.add(v);
    for (let i = 0; i < body.length; i += 1) {
      const literal = body[i];
      if (literal.negated) {
        const missing = [...requiredVars(literal)].filter((v) => !produced.has(v));
        let target = -1;
        for (let j = i + 1; j < body.length; j += 1) {
          if (body[j].negated) continue;
          const bound = producedVars(body[j]);
          if (missing.some((v) => bound.has(v))) target = j;
        }
        if (target !== -1) {
          body.splice(target, 0, body.splice(i, 1)[0]);
          moved = true;
          break;
        }
      } else {
        for (const v of producedVars(literal)) produced.add(v);
      }
    }
    if (!moved) break;
  }
  produced.clear();
  for (const v of initial) produced.add(v);
  for (const literal of body) {
    for (const nested of nestedBodies(literal)) reorderBody(nested, produced);
    if (!literal.negated) {
      for (const v of producedVars(literal)) produced.add(v);
    }
  }
  return produced;
}

function reorderRule(rule) {
  if (rule.args) {
    const initial = [];
    for (const arg of rule.args) patternVars(arg, initial);
    reorderBody(rule.body, initial);
  } else {
    reorderBody(rule.body, []);
  }
  if (rule.else) reorderRule(rule.else);
}

// The program with every negated literal after its binders, in place.
export function reorderNegations(program) {
  for (const mod of program.modules) {
    for (const rule of mod.rules) reorderRule(rule);
  }
  reorderBody(program.query, []);
  return program;
}

// The seed's safety check with a program's negated `and`/`or` spelled out as its sides
// negated one by one: the errors it reports, if any. A refusal is only OPA's when it survives
// every leaf's spelling (a head's refs moved into the body, a unification of two patterns as
// its pairs): the check runs again over the program respelled, and the refusal thrown is the
// respelled check's own, so it names the variable OPA names.
export function unsafeErrorsOf(program) {
  const copy = { modules: copyOf(program.modules), query: copyOf(program.query), tree: program.tree };
  for (const mod of copy.modules) {
    for (const rule of mod.rules) splitRule(rule);
  }
  splitNegatedLogic(copy.query);
  const errors = [];
  checkUnsafe(copy.modules, program.tree, copy.query, errors);
  if (errors.length === 0) return errors;
  try {
    acceptsRespelled(copy, [() => {}, checkUnsafe]);
  } catch (spelled) {
    throw spelled;
  }
  return [];
}

// Whether the seed's safety check accepts the program with its negated `and`/`or` spelled out;
// if it does not, the check's own error is the refusal, as OPA's safety refuses it too.
export function checkNegatedLogic(program) {
  const errors = unsafeErrorsOf(program);
  if (errors.length > 0) throw compileErrors(errors);
}

// A negated `and`/`or`, spelled for the check alone as its sides negated one by one: each side
// then asks its variables to be bound outside, which is what the negation asks of the whole.
function splitNegatedLogic(body) {
  for (let i = 0; i < body.length; i += 1) {
    const literal = body[i];
    if (literal.negated && (literal.kind === 'And' || literal.kind === 'Or')) {
      const sides = [...literal.left, ...literal.right].map((side) => ({
        ...side,
        negated: true,
        with: [...(side.with ?? []), ...(literal.with ?? [])],
      }));
      body.splice(i, 1, ...sides);
      i -= 1;
      continue;
    }
    for (const nested of nestedBodies(literal)) splitNegatedLogic(nested);
  }
}

function splitRule(rule) {
  splitNegatedLogic(rule.body);
  if (rule.else) splitRule(rule.else);
}
