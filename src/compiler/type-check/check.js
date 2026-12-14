// The L035-type-check stages: `checkFunctions` (the `functions` stage) reports calls of undefined
// functions the modules stage misses — in rule heads, and calls whose function reference has a
// variable segment — and `checkTypes` (the `types` stage) reports type errors and undefined
// references in the order OPA does: module errors, then query functions, then query errors, each
// merged pass in traversal order. The pure walkers underneath are shared with the modules-stage
// review in type-check.js.

import { CODES, RegoError } from '../../core/errors.js';
import { collectBodyLocals, collectBoundNames, dottedNameOf } from '../modules/resolve.js';
import { newCtx } from './term-helpers.js';
import { printRef } from './print.js';
import { checkBody, checkRule } from './bodies.js';
import { buildTable, sortedModules } from './infer.js';

/** Throw the collected errors as one RegoError, when there are any. */
function throwErrors(errors) {
  if (errors.length > 0) throw new RegoError(errors);
}

/** The variables a rule's head and body may use as a call's function name: its argument pattern
 *  variables plus the variables its body binds. */
function ruleLocals(rule) {
  const out = new Set();
  for (const arg of rule.args ?? []) collectBoundNames(arg, out);
  collectBodyLocals(rule.body, out);
  return out;
}

/** The variables bound by `:=` or `some` in a rule's body: the ones that shadow a call. */
function ruleShadowLocals(rule) {
  const out = new Set();
  collectBodyLocals(rule.body, out);
  return out;
}

/** The variables a query body binds, for its function calls. */
function queryLocals(query) {
  const out = new Set();
  collectBodyLocals(query, out);
  return out;
}

/** Visit every call in a term, pre-order (the call before its sub-terms), as the modules stage does. */
function walkCallsInTerm(term, visit) {
  if (term === null || typeof term !== 'object') return;
  if (term.kind === 'Call') visit(term);
  switch (term.kind) {
    case 'Ref':
      walkCallsInTerm(term.head, visit);
      for (const s of term.path) walkCallsInTerm(s, visit);
      break;
    case 'Call':
      walkCallsInTerm(term.fn, visit);
      for (const a of term.args) walkCallsInTerm(a, visit);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) walkCallsInTerm(item, visit);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        walkCallsInTerm(k, visit);
        walkCallsInTerm(v, visit);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
      walkCallsInTerm(term.term, visit);
      walkCallsInBody(term.body, visit);
      break;
    case 'ObjectCompr':
      walkCallsInTerm(term.key, visit);
      walkCallsInTerm(term.value, visit);
      walkCallsInBody(term.body, visit);
      break;
    case 'Template':
      for (const part of term.parts) {
        if (typeof part !== 'string') walkCallsInTerm(part, visit);
      }
      break;
    default:
      break;
  }
}

/** Visit every call in a body, literal by literal, including `with` values (never targets). */
function walkCallsInBody(body, visit) {
  for (const lit of body ?? []) {
    if (lit.kind === 'Expr') walkCallsInTerm(lit.term, visit);
    else if (lit.kind === 'SomeIn') {
      if (lit.key) walkCallsInTerm(lit.key, visit);
      walkCallsInTerm(lit.value, visit);
      walkCallsInTerm(lit.domain, visit);
    } else if (lit.kind === 'Every') {
      if (lit.key) walkCallsInTerm(lit.key, visit);
      walkCallsInTerm(lit.value, visit);
      walkCallsInTerm(lit.domain, visit);
      walkCallsInBody(lit.body, visit);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      walkCallsInBody(lit.left, visit);
      walkCallsInBody(lit.right, visit);
    } else if (Array.isArray(lit.body)) {
      walkCallsInBody(lit.body, visit);
    } else if (lit.term) {
      walkCallsInTerm(lit.term, visit);
    }
    for (const m of lit.with ?? []) walkCallsInTerm(m.value, visit);
  }
}

/** The undefined-function or shadowed error for one unresolved call, or null when another stage
 *  owns it. A call whose function head, or any variable segment of its function reference, is bound
 *  by `:=` or `some` is shadowed — except that in a rule head only a ref segment is shadowed, a
 *  key or value call is undefined, and in a body a shadowed head is the locals stage's job (it does
 *  not check variable segments, so those are this stage's). A call whose function head or segment
 *  is a function argument is undefined. A call whose function reference has a variable segment is
 *  undefined anywhere. With `all`, every unresolved call with a non-local head is reported too —
 *  the full list the review needs, including the ones the modules stage already reports. */
function fnCallError(call, position, locals, shadowLocals, all = false) {
  if (call.target !== null && call.target !== undefined) return null;
  const head = call.fn.kind === 'Ref' && call.fn.head.kind === 'Var' ? call.fn.head.name : null;
  const segShadow = call.fn.kind === 'Ref' &&
    call.fn.path.some((s) => s.kind === 'Var' && shadowLocals.has(s.name));
  const segLocal = call.fn.kind === 'Ref' &&
    call.fn.path.some((s) => s.kind === 'Var' && locals.has(s.name));
  if (head !== null && (shadowLocals.has(head) || locals.has(head))) {
    if (position === 'body') return null;
    if (position === 'ref') return { code: CODES.compile, message: `called function ${printRef(call.fn)} shadowed` };
    return { code: CODES.type, message: `undefined function ${printRef(call.fn)}` };
  }
  if (segShadow) {
    return { code: CODES.compile, message: `called function ${printRef(call.fn)} shadowed` };
  }
  if (segLocal) {
    return { code: CODES.type, message: `undefined function ${printRef(call.fn)}` };
  }
  if (all || dottedNameOf(call.fn) === null) {
    return { code: CODES.type, message: `undefined function ${printRef(call.fn)}` };
  }
  return null;
}

/** The undefined-function errors of one rule's head and body, in traversal order. */
function ruleFunctionsErrors(rule, errors, all = false) {
  const locals = ruleLocals(rule);
  const shadowLocals = ruleShadowLocals(rule);
  const visit = (position) => (call) => {
    const err = fnCallError(call, position, locals, shadowLocals, all);
    if (err) errors.push(err);
  };
  for (const seg of rule.ref.path) walkCallsInTerm(seg, visit('ref'));
  if (rule.key) walkCallsInTerm(rule.key, visit('key'));
  if (rule.value) walkCallsInTerm(rule.value, visit('value'));
  walkCallsInBody(rule.body, visit('body'));
  if (rule.else) ruleFunctionsErrors(rule.else, errors, all);
}

/** The undefined-function errors of all modules, in file order — the pure core of the functions
 *  stage, shared with the modules-stage review. */
export function moduleFunctionsErrors(program) {
  const errors = [];
  for (const mod of sortedModules(program.modules)) {
    for (const rule of mod.rules) ruleFunctionsErrors(rule, errors);
  }
  return errors;
}

/** Every undefined-function or shadowed error of all modules, in traversal order — the missed ones
 *  and the ones the modules stage already reports — for the modules-stage review. */
export function moduleUndefinedFunctions(program) {
  const errors = [];
  for (const mod of sortedModules(program.modules)) {
    for (const rule of mod.rules) ruleFunctionsErrors(rule, errors, true);
  }
  return errors;
}

/** The undefined-function errors of the query, in traversal order. */
export function queryFunctionsErrors(program) {
  const errors = [];
  const locals = queryLocals(program.query);
  const shadowLocals = new Set(locals);
  walkCallsInBody(program.query, (call) => {
    const err = fnCallError(call, 'body', locals, shadowLocals);
    if (err) errors.push(err);
  });
  return errors;
}

/** The inference (pass 1) errors of all modules, in file order, with the inferred table. */
export function modulePass1Errors(program, table) {
  const ctx = newCtx(program, table, 'pass1');
  for (const mod of sortedModules(program.modules)) {
    for (const rule of mod.rules) checkRule(rule, ctx);
  }
  return ctx.errors;
}

/** The merged errors of all modules (type errors and undefined references, in traversal order),
 *  with the inferred table. OPA reports both in one pass, in source order — a module's
 *  undefined reference beats a type error in a later rule or literal (probes p2/p3/p7/p36/p37). */
export function moduleErrors(program, table) {
  const ctx = newCtx(program, table, 'all');
  for (const mod of sortedModules(program.modules)) {
    for (const rule of mod.rules) checkRule(rule, ctx);
  }
  return ctx.errors;
}

/** The inference (pass 1) errors of the query, with the inferred table. */
export function queryPass1Errors(program, table) {
  const ctx = newCtx(program, table, 'pass1');
  checkBody(program.query, ctx, new Map());
  return ctx.errors;
}

/** The merged errors of the query (type errors and undefined references, in traversal order). */
export function queryErrors(program, table) {
  const ctx = newCtx(program, table, 'all');
  checkBody(program.query, ctx, new Map());
  return ctx.errors;
}

/** The undefined-reference (pass 2) errors of the modules and then the query, in traversal order. */
export function undefRefErrors(program, table) {
  const ctx = newCtx(program, table, 'pass2');
  for (const mod of sortedModules(program.modules)) {
    for (const rule of mod.rules) checkRule(rule, ctx);
  }
  checkBody(program.query, ctx, new Map());
  return ctx.errors;
}

/** The `functions` stage: calls of undefined functions the modules stage misses. */
export function checkFunctions(program) {
  throwErrors(moduleFunctionsErrors(program));
}

/** The `types` stage: module errors, then query functions, then query errors — each sub-pass
 *  throwing its errors before the next runs. Module and query errors are merged passes: type
 *  errors and undefined references in traversal order, as OPA reports them. */
export function checkTypes(program) {
  const table = buildTable(program);
  throwErrors(moduleErrors(program, table));
  throwErrors(queryFunctionsErrors(program));
  throwErrors(queryErrors(program, table));
}
