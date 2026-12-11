// The safety stage's analysis (L035-type-check): OPA's safety stage reorders each body
// so a variable a later literal produces is safe, an eq or call produces its pattern
// variables only when the rest is safe, and an assign pattern binds only when it can
// match the other side's shape. The unsafe variables are reported in OPA's order: a
// literal's produced-side variables before its required ones, literals in source order,
// a rule's head before its body.


import { CODES } from '../../core/errors.js';
import { isNumber, keyOf } from '../../core/value.js';
import { patternVars } from './reorder.js';
import { allVars, sortedVars } from './safety-terms.js';
import { patternVarsOf, safetyTermFlow } from './safety-term-flow.js';
import { isAssignExpr, safetyEveryFlow, safetyOrFlow } from './safety-bind.js';
import { safetyExprFlow } from './safety-expr.js';
import { assignSeqProgram } from './seq.js';

function someInOrder(lit, inQuery) {
  if (!inQuery && (lit.domain.kind === 'Var' || lit.domain.kind === 'Ref')) {
    return sortedVars([...patternVarsOf(lit), ...allVars(lit.domain)]);
  }
  return [...sortedVars(patternVarsOf(lit)), ...sortedVars(allVars(lit.domain))];
}

function absorbInto(acc, flow) {
  for (const v of flow.required) acc.required.add(v);
  for (const v of flow.produces) acc.produces.add(v);
  for (const v of flow.plain ?? flow.produces) acc.plainOut.add(v);
}

function negatedFlow(lit, produced, cx, inQuery, plain, acc) {
  const inner = safetyFlow({ ...lit, negated: false, with: [] }, produced, cx, inQuery, plain);
  for (const v of inner.required) acc.required.add(v);
  for (const v of inner.produces) acc.required.add(v);
  for (const v of inner.hard) acc.hard.add(v);
  return { required: acc.required, produces: acc.produces, hard: acc.hard, order: inner.order, negated: true, plain: acc.plainOut };
}

function andFlow(lit, produced, cx, inQuery, plain, acc) {
  const inner = safetyBody([...lit.left, ...lit.right], produced, cx, inQuery, plain);
  for (const v of inner.unsafe) acc.required.add(v);
  for (const v of inner.produced) if (!produced.has(v)) acc.produces.add(v);
  for (const v of inner.plain) if (!plain.has(v)) acc.plainOut.add(v);
  return { order: inner.unsafe, orderPos: inner.unsafePos };
}

function safetyFlow(lit, produced, cx, inQuery = false, plain = new Set()) {
  const acc = { required: new Set(), produces: new Set(), plainOut: new Set(), hard: new Set() };
  let exprUnsafe = null;
  let order = [];
  let orderPos = null;
  for (const m of lit.with ?? []) absorbInto(acc, safetyTermFlow(m.value, produced, cx, plain));
  if (lit.negated) return negatedFlow(lit, produced, cx, inQuery, plain, acc);
  switch (lit.kind) {
    case 'Expr': {
      const flow = safetyExprFlow(lit.term, produced, cx, inQuery, plain);
      absorbInto(acc, flow);
      for (const v of flow.hard) acc.hard.add(v);
      exprUnsafe = flow.exprUnsafe ?? null;
      order = flow.order;
      break;
    }
    case 'SomeIn': {
      absorbInto(acc, safetyTermFlow(lit.domain, produced, cx, plain));
      for (const v of patternVarsOf(lit)) acc.produces.add(v);
      order = someInOrder(lit, inQuery);
      break;
    }
    case 'Every': {
      const flow = safetyEveryFlow(lit, produced, cx, inQuery, plain);
      absorbInto(acc, flow);
      order = flow.order;
      orderPos = flow.orderPos;
      break;
    }
    case 'And':
      ({ order, orderPos } = andFlow(lit, produced, cx, inQuery, plain, acc));
      break;
    case 'Or': {
      const flow = safetyOrFlow(lit, produced, cx, inQuery, plain);
      absorbInto(acc, flow);
      order = flow.order;
      orderPos = flow.orderPos;
      break;
    }
    default:
      break;
  }
  return { required: acc.required, produces: acc.produces, hard: acc.hard, exprUnsafe, order, orderPos, plain: acc.plainOut };
}

function takeReadyLits(remaining, state) {
  let moved = true;
  while (moved) {
    moved = false;
    for (let i = 0; i < remaining.length; i++) {
      const lit = remaining[i];
      const flow = safetyFlow(lit, state.produced, state.cx, state.inQuery, state.plain);
      const ready = isAssignExpr(lit) || [...flow.required].every((v) => state.produced.has(v));
      if (ready) {
        for (const v of flow.produces) state.produced.add(v);
        for (const v of flow.plain) state.plain.add(v);
        state.taken.add(lit);
        remaining.splice(i, 1);
        moved = true;
        break;
      }
    }
  }
}

// Assigns taken before their object keys were produced bind more once the keys
// arrive: run their flows again, and let the new bindings ready more literals.
function rerunAssigns(body, state) {
  let grew = false;
  for (const lit of body) {
    if (!isAssignExpr(lit)) continue;
    const flow = safetyFlow(lit, state.produced, state.cx, state.inQuery, state.plain);
    for (const v of flow.produces) {
      if (!state.produced.has(v)) {
        state.produced.add(v);
        grew = true;
      }
    }
  }
  return grew;
}

function collectUnsafe(body, state) {
  const unsafe = [];
  const unsafePos = [];
  const seen = new Set();
  const push = (name, seq) => {
    if (!seen.has(name)) {
      seen.add(name);
      unsafe.push(name);
      unsafePos.push({ name, seq });
    }
  };
  for (const lit of body) {
    if (state.taken.has(lit) && !isAssignExpr(lit)) continue;
    const flow = safetyFlow(lit, state.produced, state.cx, state.inQuery, state.plain);
    for (const v of flow.order) {
      if (!state.produced.has(v) || flow.hard.has(v)) {
        push(v, flow.orderPos?.find((e) => e.name === v)?.seq ?? lit._seq ?? 0);
      }
    }
    if (flow.exprUnsafe && flow.exprUnsafe.every((v) => state.produced.has(v))) {
      push('\0expression is unsafe', lit._seq ?? 0);
    }
  }
  return { unsafe, unsafePos };
}

function safetyBody(body, initial, cx, inQuery = false, plainInitial = new Set()) {
  const state = { produced: new Set(initial), plain: new Set(plainInitial), taken: new Set(), cx, inQuery };
  const remaining = [...body];
  // An assign's pattern variables are safe by declaration when the pattern can bind,
  // and its object values bind once their keys are produced, so assigns take part in
  // the same closure as the other literals: each pass takes every literal whose
  // required variables are produced, assigns included whatever their right side needs.
  let grew = true;
  while (grew) {
    takeReadyLits(remaining, state);
    grew = rerunAssigns(body, state);
  }
  const { unsafe, unsafePos } = collectUnsafe(body, state);
  return { produced: state.produced, unsafe, unsafePos, plain: state.plain };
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

function bodyVars(body, out = new Set()) {
  for (const lit of body) {
    if (lit.kind === 'Expr') for (const v of allVars(lit.term)) out.add(v);
    else if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
      if (lit.key) for (const v of allVars(lit.key)) out.add(v);
      for (const v of allVars(lit.value)) out.add(v);
      for (const v of allVars(lit.domain)) out.add(v);
      if (lit.kind === 'Every') bodyVars(lit.body, out);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      bodyVars(lit.left, out);
      bodyVars(lit.right, out);
    }
    for (const m of lit.with ?? []) for (const v of allVars(m.value)) out.add(v);
  }
  return out;
}

function ruleUnsafeVarsPos(rule, cx) {
  const initial = [];
  for (const a of rule.args ?? []) patternVars(a, initial);
  // A ref segment variable in the head's key or value is bound by the head itself.
  for (const term of [rule.key, rule.value]) {
    if (term) for (const v of safetyTermFlow(term, new Set(initial), cx).produces) initial.push(v);
  }
  const { produced, unsafePos } = safetyBody(rule.body, initial, cx);
  // An eq call in the head's key or value is OPA's unsafe expression.
  for (const term of [rule.key, rule.value]) {
    if (term && safetyTermFlow(term, produced, cx).unsafeTerm) return [{ name: '\0expression is unsafe', seq: term._seq ?? 0 }];
  }
  const head = headUnsafeVars(rule, produced, cx);
  const headSeq = (v) => {
    for (const term of [...rule.ref.path, rule.key, rule.value]) {
      if (term && allVars(term).includes(v)) return term._seq ?? 0;
    }
    return 0;
  };
  // OPA reports a head variable that never occurs in the body before the body's unsafe
  // variables; a head variable occurring in the body reports in the body's order.
  const inBody = bodyVars(rule.body);
  const out = [];
  const seen = new Set();
  const push = (entry) => {
    if (!seen.has(entry.name)) {
      seen.add(entry.name);
      out.push(entry);
    }
  };
  for (const v of head) if (!inBody.has(v)) push({ name: v, seq: headSeq(v) });
  for (const entry of unsafePos) push(entry);
  for (const v of head) push({ name: v, seq: headSeq(v) });
  if (rule.else) out.push(...ruleUnsafeVarsPos(rule.else, cx));
  return out;
}

/**
 * The modules' unsafe variables in OPA's order, as rego_unsafe_var_error records: OPA's
 * safety stage reorders bodies, so a variable produced by a later literal is safe. The
 * query is not judged here: OPA compiles the modules first.
 */
export function unsafeModuleVars(program, ordered) {
  return unsafeModuleVarsSeq(program, ordered).map(({ code, message }) => ({ code, message }));
}

/** The modules' unsafe variables with source positions. */
export function unsafeModuleVarsSeq(program, ordered) {
  assignSeqProgram(program);
  const cx = { tree: program.tree, nodeAt: safetyNodeAt, safetyBody };
  const errors = [];
  for (const mod of ordered) {
    for (const rule of mod.rules) {
      for (const { name, seq } of ruleUnsafeVarsPos(rule, cx)) {
        errors.push({ code: CODES.unsafeVar, message: name.startsWith('\0') ? name.slice(1) : `var ${name} is unsafe`, seq });
      }
    }
  }
  return errors;
}

/** The query's unsafe variables in OPA's order, as rego_unsafe_var_error records. */
export function unsafeQueryVars(program) {
  const cx = { tree: program.tree, nodeAt: safetyNodeAt, safetyBody };
  return safetyBody(program.query, [], cx, true).unsafe
    .map((name) => ({ code: CODES.unsafeVar, message: name.startsWith('\0') ? name.slice(1) : `var ${name} is unsafe` }));
}
