// L035-type-check: The type checker: arguments against builtin declarations, rule and function result types,
// undefined functions, rego_type_error. Its row is in DESIGN.md "Leaves". Two stages: `functions`
// reports every call of an undefined function and every arity mismatch, in source order, with OPA's
// words (`function <path> has arity <n>, got <m> argument` — singular for one); `types` infers every
// rule and function signature to a fixpoint and then checks every body against the catalogue's
// declarations and those signatures. A rule's head errors are listed before its body's, as OPA sorts
// them, though the body is walked first so its constraints settle before the head is read.

import { catalogueEntry } from '../core/catalogue.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage, specialOf } from '../core/registry.js';
import { refPathText } from '../core/text.js';
import { collectBodyLocals, collectBoundNames, dottedNameOf } from './modules/resolve.js';
import { nodeAt } from './modules/safety.js';
import { buffered, newCtx } from './type-check/ctx.js';
import { typeOfTerm } from './type-check/infer.js';
import { inferSigs } from './type-check/sigs.js';
import { reviewModules } from './type-check/veto.js';
import { walkBody } from './type-check/walk.js';

/** The arity of a function rule set: its first definition's argument count. */
function fnArity(rs) {
  return rs.rules[0]?.args?.length ?? rs.default?.args?.length ?? 0;
}

/** OPA's arity message for a call of `count` arguments on a function of `arity`, in a query or a rule. */
function arityMessage(inQuery, path, arity, count) {
  return inQuery
    ? `${path}: arity mismatch`
    : `function ${path} has arity ${arity}, got ${count} argument${count === 1 ? '' : 's'}`;
}

/** A builtin call's arity: outside the output allowance it is an arity mismatch. */
function checkBuiltinArity(node, top, errors) {
  const entry = catalogueEntry(node.target.name);
  if (entry !== undefined && specialOf(node.target.name) === undefined
    && (node.args.length < entry.arity || node.args.length > entry.arity + (top ? 1 : 0))) {
    errors.push({ code: CODES.type, message: `${node.target.name}: arity mismatch` });
  }
}

/** A user-function call's arity: outside the output allowance it is an arity mismatch. */
function checkFunctionArity(node, tree, errors, inQuery, top) {
  const rs = nodeAt(tree, node.target.path)?.rules;
  if (rs === undefined || rs === null) return;
  const arity = fnArity(rs);
  if (node.args.length < arity || node.args.length > arity + (top ? 1 : 0)) {
    errors.push({ code: CODES.type, message: arityMessage(inQuery, refPathText(node.target.path), arity, node.args.length) });
  }
}

/** One call of the `functions` stage: undefined, or an arity outside the output allowance.
 * `inHead` marks a rule head (value, key, ref path); `top` a top-level body expression. A call on
 * a local variable is `undefined function <name>` in a head, a bare body expression, and a query —
 * but nested inside a body term (an assign's right side, an array element) it is the locals
 * stage's `called function <name> shadowed`, so only those are skipped here. */
function checkCall(node, locals, tree, errors, inQuery, top, inHead) {
  const { target } = node;
  if (target !== null && target.kind === 'builtin') {
    checkBuiltinArity(node, top, errors);
    return;
  }
  if (target !== null && target.kind === 'function') {
    checkFunctionArity(node, tree, errors, inQuery, top);
    return;
  }
  if (node.fn.kind === 'Ref' && node.fn.head.kind === 'Var' && locals.has(node.fn.head.name)
    && !inHead && !top) return;
  const name = dottedNameOf(node.fn);
  if (name === null) return;
  if (name.startsWith('data.')) {
    const at = nodeAt(tree, name.split('.').slice(1));
    if (at !== undefined && at.rules !== null && at.rules.kind !== 'function') {
      if (top ? node.args.length >= 2 : node.args.length >= 1) {
        // A complete, set, or object rule called as a function: OPA always uses the rule form,
        // even nested in a query assign; only a top-level call stays `undefined function`.
        errors.push({ code: CODES.type, message: arityMessage(false, name, 0, node.args.length) });
      }
      return;
    }
  }
  errors.push({ code: CODES.type, message: `undefined function ${name}` });
}

/** A collection term: every element, key, and value. */
function checkCollectionTerm(node, locals, tree, errors, inQuery, inHead) {
  if (node.kind === 'ObjectTerm') {
    for (const [k, v] of node.entries) {
      checkTerm(k, locals, tree, errors, inQuery, false, inHead);
      checkTerm(v, locals, tree, errors, inQuery, false, inHead);
    }
    return;
  }
  for (const item of node.items) checkTerm(item, locals, tree, errors, inQuery, false, inHead);
}

/** A comprehension term: its head, then its body. */
function checkComprTerm(node, locals, tree, errors, inQuery, inHead) {
  if (node.kind === 'ObjectCompr') {
    checkTerm(node.key, locals, tree, errors, inQuery, false, inHead);
    checkTerm(node.value, locals, tree, errors, inQuery, false, inHead);
  } else {
    checkTerm(node.term, locals, tree, errors, inQuery, false, inHead);
  }
  checkBody(node.body, locals, tree, errors, inQuery);
}

function checkTerm(node, locals, tree, errors, inQuery, top = false, inHead = false) {
  if (node === null || node === undefined || typeof node !== 'object') return;
  switch (node.kind) {
    case 'Call':
      for (const a of node.args) checkTerm(a, locals, tree, errors, inQuery, false, inHead);
      checkTerm(node.fn, locals, tree, errors, inQuery, false, inHead);
      checkCall(node, locals, tree, errors, inQuery, top, inHead);
      break;
    case 'Ref':
      checkTerm(node.head, locals, tree, errors, inQuery, false, inHead);
      for (const s of node.path) checkTerm(s, locals, tree, errors, inQuery, false, inHead);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
    case 'ObjectTerm':
      checkCollectionTerm(node, locals, tree, errors, inQuery, inHead);
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      checkComprTerm(node, locals, tree, errors, inQuery, inHead);
      break;
    case 'Template':
      for (const part of node.parts) if (typeof part !== 'string') checkTerm(part, locals, tree, errors, inQuery, false, inHead);
      break;
    default:
      break;
  }
}

function checkBody(body, locals, tree, errors, inQuery) {
  for (const lit of body ?? []) {
    switch (lit.kind) {
      case 'Expr':
        checkTerm(lit.term, locals, tree, errors, inQuery, true);
        break;
      case 'SomeIn':
        checkTerm(lit.domain, locals, tree, errors, inQuery);
        break;
      case 'Every':
        checkTerm(lit.domain, locals, tree, errors, inQuery);
        checkBody(lit.body, locals, tree, errors, inQuery);
        break;
      case 'And':
      case 'Or':
        checkBody(lit.left, locals, tree, errors, inQuery);
        checkBody(lit.right, locals, tree, errors, inQuery);
        break;
      default:
        break;
    }
    for (const m of lit.with ?? []) checkTerm(m.value, locals, tree, errors, inQuery);
  }
}

function checkRule(rule, tree, errors) {
  const locals = new Set();
  if (rule.args) for (const a of rule.args) collectBoundNames(a, locals);
  collectBodyLocals(rule.body, locals);
  for (const s of rule.ref.path) checkTerm(s, locals, tree, errors, false, false, true);
  if (rule.key) checkTerm(rule.key, locals, tree, errors, false, false, true);
  if (rule.value) checkTerm(rule.value, locals, tree, errors, false, false, true);
  checkBody(rule.body, locals, tree, errors, false);
  if (rule.else) checkRule(rule.else, tree, errors);
}

// checkFunctions(program): the `functions` stage: every call of an undefined function reported.
export function checkFunctions(program) {
  const errors = [];
  for (const mod of program.modules) for (const rule of mod.rules) checkRule(rule, program.tree, errors);
  const queryLocals = new Set();
  collectBodyLocals(program.query, queryLocals);
  checkBody(program.query, queryLocals, program.tree, errors, true);
  if (errors.length > 0) throw compileErrors(errors);
}

/** One rule of the `types` stage: its body, then its head, the head's errors listed first. */
function checkRuleTypes(rule, ctx) {
  const env = new Map();
  const bodyCtx = buffered(ctx);
  walkBody(rule.body, env, bodyCtx, typeOfTerm);
  const headCtx = buffered(ctx);
  if (rule.key !== null && rule.key !== undefined) typeOfTerm(rule.key, env, headCtx);
  if (rule.value !== null && rule.value !== undefined) typeOfTerm(rule.value, env, headCtx);
  ctx.errors.push(...headCtx.errors, ...bodyCtx.errors);
  if (rule.else !== null && rule.else !== undefined) checkRuleTypes(rule.else, ctx);
}

// checkTypes(program): the `types` stage: every body type-checked.
export function checkTypes(program) {
  const sigs = inferSigs(program.tree);
  const ctx = newCtx(sigs, program.tree);
  for (const mod of program.modules) for (const rule of mod.rules) checkRuleTypes(rule, ctx);
  ctx.query = true;
  walkBody(program.query, new Map(), ctx, typeOfTerm);
  if (ctx.errors.length > 0) throw compileErrors(ctx.errors);
}

defineStage('functions', checkFunctions);
defineStage('types', checkTypes);
onStageError(reviewModules);
