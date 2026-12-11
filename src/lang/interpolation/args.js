// L036-interpolation: templates in function argument patterns. A template there binds nothing: it is replaced by a
// fresh variable and an equality appended to the body, so the body binds the variables the template reads before
// the template is checked against the argument, as OPA's rewrite has it. interpolation.js runs this after the
// compile stages, in every rule and else chain.

// A template in an argument pattern, replaced by a fresh variable; the checks collect [template, variable] pairs.
function liftTemplates(term, checks, fresh) {
  if (term.kind === 'Template') {
    const variable = { kind: 'Var', name: fresh(), text: term.text };
    checks.push([term, variable]);
    return variable;
  }
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    return { ...term, items: term.items.map((item) => liftTemplates(item, checks, fresh)) };
  }
  if (term.kind === 'ObjectTerm') {
    return { ...term, entries: term.entries.map(([k, v]) => [liftTemplates(k, checks, fresh), liftTemplates(v, checks, fresh)]) };
  }
  return term;
}

export function eqCall(left, right, text) {
  return {
    kind: 'Call',
    text,
    fn: { kind: 'Ref', text: 'eq', head: { kind: 'Var', name: 'eq', text: 'eq' }, path: [] },
    args: [left, right],
    target: { kind: 'builtin', name: 'eq' },
    infix: '=',
  };
}

function checkLiteral([template, variable]) {
  return { kind: 'Expr', text: template.text, term: eqCall(template, variable, template.text), negated: false, with: [] };
}

export function liftFunctionArgs(program) {
  let count = 0;
  const fresh = () => `template\u0000${count++}`;
  const visit = (rule) => {
    if (rule.args) {
      const checks = [];
      rule.args = rule.args.map((arg) => liftTemplates(arg, checks, fresh));
      if (checks.length > 0) rule.body = [...rule.body, ...checks.map(checkLiteral)];
    }
    if (rule.else) visit(rule.else);
  };
  for (const mod of program.modules) for (const rule of mod.rules) visit(rule);
}
