// The `functions` and `types` compile stages (L035-type-check, DESIGN.md "Compile stages").
// The functions stage reports a call no function answers: an undefined function, or a function a local
// shadows in a rule head's ref path. The types stage checks every call's arguments, every `=` unification,
// every `in`, and every ref against the types the fixpoint infers, in OPA's order: modules in file-name
// order, rules in order, the head before the body, the query last. A stage throws one RegoError holding
// every error it found; a case compares only the first, so the first must be OPA's.

import { CODES, compileErrors } from '../core/errors.js';
import { onStageError } from '../core/compile.js';
import { defineStage } from '../core/registry.js';
import { checkBody } from './type-check/body.js';
import { checkCall } from './type-check/calls.js';
import { flushPending, inferTerm, makeCtx } from './type-check/engine.js';
import { bindPattern } from './type-check/patterns.js';
import { computeTypes, orderedModules } from './type-check/fixpoint.js';
import { refTextOf } from './type-check/reftext.js';

/** The source name of a var (`text` keeps it after the locals stage renames it). */
function sourceName(node) {
  return node.text ?? node.name;
}

/** Collect the source names a term binds, into `out`. */
function collectNames(node, out) {
  if (!node || typeof node !== 'object') return;
  if (node.kind === 'Var') out.add(sourceName(node));
  else if (node.kind === 'ArrayTerm' || node.kind === 'SetTerm') {
    for (const item of node.items) collectNames(item, out);
  } else if (node.kind === 'ObjectTerm') {
    for (const [, v] of node.entries) collectNames(v, out);
  }
}

/** The locals a body's top-level declarations bind, by source name. */
function collectBodyLocals(body, out) {
  for (const lit of body) {
    if (lit.kind === 'Expr' && lit.term.kind === 'Call' && lit.term.infix === ':=') {
      collectNames(lit.term.args[0], out);
    } else if (lit.kind === 'Some') {
      for (const v of lit.vars) out.add(sourceName(v));
    } else if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
      if (lit.key) collectNames(lit.key, out);
      collectNames(lit.value, out);
    }
  }
}

/** The locals a rule's head sees: its args and its body's top-level declarations, by source name. */
function collectRuleLocals(rule, out) {
  if (rule.args) for (const a of rule.args) collectNames(a, out);
  collectBodyLocals(rule.body, out);
}

/** Report the target-less call `term` into `errors`; `inRef` is true in a rule head's ref path. */
function reportCall(term, locals, inRef, errors) {
  if (term.target !== null && term.target !== undefined) return;
  const fn = term.fn;
  const name = fn.kind === 'Ref' ? refTextOf(fn) : (fn.text ?? '');
  const headName = fn.kind === 'Ref' && fn.head.kind === 'Var' ? fn.head.name : null;
  if (inRef && headName !== null && locals.has(headName)) {
    errors.push({ code: CODES.compile, message: `called function ${name} shadowed` });
  } else {
    errors.push({ code: CODES.type, message: `undefined function ${name}` });
  }
}

/** Report every target-less call in the children of `term` into `errors`. */
function checkTermChildren(term, locals, inRef, errors, seen) {
  switch (term.kind) {
    case 'Ref':
      checkCallsInTerm(term.head, locals, inRef, errors, seen);
      for (const s of term.path) checkCallsInTerm(s, locals, inRef, errors, seen);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) checkCallsInTerm(item, locals, inRef, errors, seen);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        checkCallsInTerm(k, locals, inRef, errors, seen);
        checkCallsInTerm(v, locals, inRef, errors, seen);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
      checkCallsInTerm(term.term, locals, inRef, errors, seen);
      checkCallsInBody(term.body, locals, errors, seen);
      break;
    case 'ObjectCompr':
      checkCallsInTerm(term.key, locals, inRef, errors, seen);
      checkCallsInTerm(term.value, locals, inRef, errors, seen);
      checkCallsInBody(term.body, locals, errors, seen);
      break;
    case 'Template':
      for (const p of term.parts) if (p.kind !== 'Scalar') checkCallsInTerm(p, locals, inRef, errors, seen);
      break;
    default:
      break;
  }
}

/** Report every target-less call in `term` into `errors`; `inRef` is true inside a rule head's ref path. */
function checkCallsInTerm(term, locals, inRef, errors, seen) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Call') {
    if (!seen.has(term)) {
      seen.add(term);
      reportCall(term, locals, inRef, errors);
    }
    checkCallsInTerm(term.fn, locals, inRef, errors, seen);
    for (const a of term.args) checkCallsInTerm(a, locals, inRef, errors, seen);
    return;
  }
  checkTermChildren(term, locals, inRef, errors, seen);
}

/** Report every target-less call in the body `body` into `errors`. */
function checkCallsInBody(body, locals, errors, seen) {
  for (const lit of body) {
    switch (lit.kind) {
      case 'Expr':
        checkCallsInTerm(lit.term, locals, false, errors, seen);
        break;
      case 'SomeIn':
        if (lit.key) checkCallsInTerm(lit.key, locals, false, errors, seen);
        checkCallsInTerm(lit.value, locals, false, errors, seen);
        checkCallsInTerm(lit.domain, locals, false, errors, seen);
        break;
      case 'Every':
        if (lit.key) checkCallsInTerm(lit.key, locals, false, errors, seen);
        checkCallsInTerm(lit.value, locals, false, errors, seen);
        checkCallsInTerm(lit.domain, locals, false, errors, seen);
        checkCallsInBody(lit.body, locals, errors, seen);
        break;
      case 'And':
      case 'Or':
        checkCallsInBody(lit.left, locals, errors, seen);
        checkCallsInBody(lit.right, locals, errors, seen);
        break;
      default:
        break;
    }
    for (const m of lit.with ?? []) checkCallsInTerm(m.value, locals, false, errors, seen);
  }
}

/** The undefined functions of `program`, in OPA's order; `onlyNonLocal` drops calls a local shadows. */
function findUndefinedFunctions(program, onlyNonLocal) {
  const errors = [];
  const seen = new Set();
  const ordered = orderedModules(program);
  for (const mod of ordered) {
    for (const rule of mod.rules) {
      let link = rule;
      while (link !== null && link !== undefined) {
        const locals = new Set();
        collectRuleLocals(link, locals);
        for (const s of link.ref.path) checkCallsInTerm(s, locals, !onlyNonLocal, errors, seen);
        if (link.key) checkCallsInTerm(link.key, locals, false, errors, seen);
        if (link.value) checkCallsInTerm(link.value, locals, false, errors, seen);
        checkCallsInBody(link.body, locals, errors, seen);
        link = link.else;
      }
    }
  }
  const qlocals = new Set();
  collectBodyLocals(program.query, qlocals);
  checkCallsInBody(program.query, qlocals, errors, seen);
  if (onlyNonLocal) return errors.filter((e) => e.code !== CODES.compile);
  return errors;
}

/** The `functions` stage: a call no function answers, in OPA's order. */
export function checkFunctions(program) {
  const errors = findUndefinedFunctions(program, false);
  if (errors.length > 0) throw compileErrors(errors);
}

/**
 * OPA checks undefined functions before safety and recursion, so when the modules stage fails with one of
 * those, an undefined function the modules stage missed (a non-dotted ref, which its dotted-name check
 * cannot name) is the error OPA reports. This review replaces it, and only it.
 */
onStageError((name, error, program) => {
  if (name !== 'modules') return false;
  if (error.code !== CODES.unsafeVar && error.code !== CODES.recursion) return false;
  const found = findUndefinedFunctions(program, true);
  if (found.length === 0) return false;
  throw compileErrors(found);
});

/** Check one rule for type errors: its body once silently to bind its vars, then its head, then its body. */
function checkRuleTypes(rule, ctx) {
  const env = new Map();
  if (rule.args) for (const a of rule.args) bindPattern(a, { kind: 'any', of: [] }, env);
  const silent = makeCtx(ctx.program, ctx.ruleTypes, ctx.funcTypes);
  silent.checkBody = checkBody;
  silent.checkCall = checkCall;
  checkBody(rule.body, env, silent);
  const headTerms = [];
  for (const s of rule.ref.path) headTerms.push(s);
  if (rule.key && !headTerms.includes(rule.key)) headTerms.push(rule.key);
  if (rule.value && !headTerms.includes(rule.value)) headTerms.push(rule.value);
  for (const term of headTerms) {
    const before = ctx.errors.length;
    inferTerm(term, env, ctx);
    flushPending(ctx, before);
  }
  checkBody(rule.body, env, ctx);
}

/** The `types` stage: every call, unification, `in` and ref, in OPA's order. */
export function checkTypes(program) {
  const { ruleTypes, funcTypes } = computeTypes(program);
  const ctx = makeCtx(program, ruleTypes, funcTypes);
  ctx.checkBody = checkBody;
  ctx.checkCall = checkCall;
  const ordered = orderedModules(program);
  for (const mod of ordered) {
    for (const rule of mod.rules) {
      let link = rule;
      while (link !== null && link !== undefined) {
        checkRuleTypes(link, ctx);
        link = link.else;
      }
    }
  }
  ctx.inQuery = true;
  const qenv = new Map();
  checkBody(program.query, qenv, ctx);
  if (ctx.errors.length > 0) throw compileErrors(ctx.errors);
}

defineStage('functions', checkFunctions);
defineStage('types', checkTypes);
