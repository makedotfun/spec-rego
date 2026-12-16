// Shapes of the normalized recursion model that OPA's AST walks visit: all refs and all variables, in OPA's order.

function walkItems(items, handlers) {
  for (const item of items) walkTerm(item, handlers);
}

function walkClosure(term, handlers) {
  if (term.kind === 'ObjectCompr') {
    walkTerm(term.key, handlers);
    walkTerm(term.value, handlers);
  } else {
    walkTerm(term.term, handlers);
  }
  walkBody(term.body, handlers);
}

function walkEvery(term, handlers) {
  if (term.key !== null && term.key !== undefined) walkTerm(term.key, handlers);
  walkTerm(term.value, handlers);
  walkTerm(term.domain, handlers);
  walkBody(term.body, handlers);
}

function walkTerm(term, handlers) {
  if (term === null || term === undefined) return;
  if (term.kind === 'Var') {
    if (handlers.variable !== undefined) handlers.variable(term);
  } else if (term.kind === 'Ref') {
    if (handlers.ref !== undefined) handlers.ref(term);
    walkTerm(term.head, handlers);
    walkItems(term.path, handlers);
  } else if (term.kind === 'Call') {
    walkTerm(term.fn, handlers);
    walkItems(term.args, handlers);
  } else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    walkItems(term.items, handlers);
  } else if (term.kind === 'ObjectTerm') {
    for (const [k, v] of term.entries) {
      walkTerm(k, handlers);
      walkTerm(v, handlers);
    }
  } else if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    walkClosure(term, handlers);
  } else if (term.kind === 'Template') {
    walkItems(term.parts.filter((p) => typeof p !== 'string'), handlers);
  } else if (term.kind === 'Every') {
    walkEvery(term, handlers);
  } else if (term.kind === 'And' || term.kind === 'Or') {
    walkBody(term.left, handlers);
    walkBody(term.right, handlers);
  }
}

function walkExpr(expr, handlers) {
  if (expr === null || expr === undefined) return;
  walkTerm(expr.term, handlers);
  for (const mod of expr.with ?? []) {
    walkTerm(mod.target, handlers);
    walkTerm(mod.value, handlers);
  }
}

function walkBody(body, handlers) {
  for (const expr of body ?? []) walkExpr(expr, handlers);
}

function walkHead(model, handlers) {
  for (const arg of model.args ?? []) walkTerm(arg, handlers);
  if (model.key !== null && model.key !== undefined) walkTerm(model.key, handlers);
  if (model.value !== null && model.value !== undefined) walkTerm(model.value, handlers);
}

/** Calls `ref(ref)` for every ref of `expr`, in OPA WalkRefs order. */
export function walkExprRefs(expr, visit) {
  walkExpr(expr, { ref: visit });
}

/** Calls `ref(ref)` for every ref in a rule's body lockstep with its body index, then its head at len(body). */
export function walkRuleRefs(model, visit) {
  model.body.forEach((expr, at) => walkExprRefs(expr, (ref) => visit(ref, at)));
  walkHead(model, { ref: (ref) => visit(ref, model.body.length) });
}

/** Adds every variable name in `expr` to `out`. */
export function collectExprVars(expr, out) {
  walkExpr(expr, { variable: (v) => out.add(v.name) });
}

/** Adds every variable name in `model`'s head to `out`. */
export function collectHeadVars(model, out) {
  walkHead(model, { variable: (v) => out.add(v.name) });
}

/** Adds every variable name in `body` to `out`. */
export function collectBodyVars(body, out) {
  walkBody(body, { variable: (v) => out.add(v.name) });
}
