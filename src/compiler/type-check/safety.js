// The safety stage's analysis (L035-type-check): OPA's safety stage reorders each body
// so a variable a later literal produces is safe, an eq or call produces its pattern
// variables only when the rest is safe, and an assign pattern binds only when it can
// match the other side's shape. The unsafe variables are reported in OPA's order: a
// literal's produced-side variables before its required ones, literals in source order,
// a rule's head before its body.


import { CODES } from '../../core/errors.js';
import { isNumber, keyOf } from '../../core/value.js';
import { patternVars } from './reorder.js';
import {
  allVars, patternMatches, patternVarsOf, safetyTermFlow, sortedVars,
} from './safety-terms.js';
import { isAssignExpr, safetyEveryFlow, safetyOrFlow } from './safety-bind.js';
import { safetyExprFlow } from './safety-expr.js';

function someInOrder(lit, inQuery) {
  if (!inQuery && (lit.domain.kind === 'Var' || lit.domain.kind === 'Ref')) {
    return sortedVars([...patternVarsOf(lit), ...allVars(lit.domain)]);
  }
  return [...sortedVars(patternVarsOf(lit)), ...sortedVars(allVars(lit.domain))];
}

function safetyFlow(lit, produced, cx, inQuery = false) {
  const required = new Set();
  const produces = new Set();
  const hard = new Set();
  let order = [];
  const absorb = (flow) => {
    for (const v of flow.required) required.add(v);
    for (const v of flow.produces) produces.add(v);
  };
  for (const m of lit.with ?? []) absorb(safetyTermFlow(m.value, produced, cx));
  if (lit.negated) {
    const inner = safetyFlow({ ...lit, negated: false, with: [] }, produced, cx, inQuery);
    for (const v of inner.required) required.add(v);
    for (const v of inner.produces) required.add(v);
    for (const v of inner.hard) hard.add(v);
    return { required, produces, hard, order: inner.order, negated: true };
  }
  switch (lit.kind) {
    case 'Expr': {
      const flow = safetyExprFlow(lit.term, produced, cx, inQuery);
      absorb(flow);
      for (const v of flow.hard) hard.add(v);
      order = flow.order;
      break;
    }
    case 'SomeIn': {
      absorb(safetyTermFlow(lit.domain, produced, cx));
      for (const v of patternVarsOf(lit)) produces.add(v);
      order = someInOrder(lit, inQuery);
      break;
    }
    case 'Every': {
      const flow = safetyEveryFlow(lit, produced, cx, inQuery);
      absorb(flow);
      order = flow.order;
      break;
    }
    case 'And': {
      const inner = safetyBody([...lit.left, ...lit.right], produced, cx);
      for (const v of inner.unsafe) required.add(v);
      for (const v of inner.produced) if (!produced.has(v)) produces.add(v);
      order = inner.unsafe;
      break;
    }
    case 'Or': {
      const flow = safetyOrFlow(lit, produced, cx, inQuery);
      absorb(flow);
      order = flow.order;
      break;
    }
    default:
      break;
  }
  return { required, produces, hard, order };
}


function safetyBody(body, initial, cx, inQuery = false) {
  const produced = new Set(initial);
  const remaining = [];
  const taken = new Set();
  // An assign's pattern variables are safe by declaration when the pattern can bind:
  // only its right side's variables can be unsafe.
  for (const lit of body) {
    if (isAssignExpr(lit) && patternMatches(lit.term.args[0], lit.term.args[1])) {
      const flow = safetyFlow(lit, produced, cx, inQuery);
      for (const v of flow.produces) produced.add(v);
      taken.add(lit);
    } else remaining.push(lit);
  }
  let moved = true;
  while (moved) {
    moved = false;
    for (let i = 0; i < remaining.length; i++) {
      const flow = safetyFlow(remaining[i], produced, cx, inQuery);
      if (flow.hard.size === 0 && [...flow.required].every((v) => produced.has(v))) {
        for (const v of flow.produces) produced.add(v);
        taken.add(remaining[i]);
        remaining.splice(i, 1);
        moved = true;
        break;
      }
    }
  }
  const unsafe = [];
  const seen = new Set();
  for (const lit of body) {
    if (taken.has(lit) && !isAssignExpr(lit)) continue;
    const flow = safetyFlow(lit, produced, cx, inQuery);
    for (const v of flow.order) {
      if ((!produced.has(v) || flow.hard.has(v)) && !seen.has(v)) {
        seen.add(v);
        unsafe.push(v);
      }
    }
  }
  return { produced, unsafe };
}

function safetyNodeAt(tree, path) {
  return path.reduce((node, seg) => node?.children.get(isNumber(seg) ? `n:${seg.text}` : keyOf(seg)), tree);
}

function headUnsafeVars(rule, produced, cx) {
  const headOrder = [];
  const headRequired = new Set();
  for (const seg of rule.ref.path) {
    headOrder.push(...sortedVars(allVars(seg)));
    for (const v of safetyTermFlow(seg, produced, cx).required) headRequired.add(v);
    if (seg.kind === 'Var') headRequired.add(seg.name);
  }
  if (rule.key) {
    headOrder.push(...sortedVars(allVars(rule.key)));
    for (const v of safetyTermFlow(rule.key, produced, cx).required) headRequired.add(v);
  }
  if (rule.value) {
    headOrder.push(...(rule.value.kind === 'Call' ? safetyExprFlow(rule.value, produced, cx).order : sortedVars(allVars(rule.value))));
    for (const v of safetyTermFlow(rule.value, produced, cx).required) headRequired.add(v);
  }
  const out = [];
  const seen = new Set();
  for (const v of headOrder) {
    if (headRequired.has(v) && !produced.has(v) && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

function ruleUnsafeVars(rule, cx) {
  const initial = [];
  for (const a of rule.args ?? []) patternVars(a, initial);
  // A ref segment variable in the head's key or value is bound by the head itself.
  for (const term of [rule.key, rule.value]) {
    if (term) for (const v of safetyTermFlow(term, new Set(initial), cx).produces) initial.push(v);
  }
  const { produced, unsafe } = safetyBody(rule.body, initial, cx);
  const out = headUnsafeVars(rule, produced, cx);
  const seen = new Set(out);
  for (const v of unsafe) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  if (rule.else) out.push(...ruleUnsafeVars(rule.else, cx));
  return out;
}

/**
 * The modules' unsafe variables in OPA's order, as rego_unsafe_var_error records: OPA's
 * safety stage reorders bodies, so a variable produced by a later literal is safe. The
 * query is not judged here: OPA compiles the modules first.
 */
export function unsafeModuleVars(program, ordered) {
  const cx = { tree: program.tree, nodeAt: safetyNodeAt, safetyBody };
  const errors = [];
  for (const mod of ordered) {
    for (const rule of mod.rules) {
      for (const name of ruleUnsafeVars(rule, cx)) {
        errors.push({ code: CODES.unsafeVar, message: `var ${name} is unsafe` });
      }
    }
  }
  return errors;
}

/** The query's unsafe variables in OPA's order, as rego_unsafe_var_error records. */
export function unsafeQueryVars(program) {
  const cx = { tree: program.tree, nodeAt: safetyNodeAt, safetyBody };
  return safetyBody(program.query, [], cx, true).unsafe
    .map((name) => ({ code: CODES.unsafeVar, message: `var ${name} is unsafe` }));
}
