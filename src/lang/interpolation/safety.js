// Argument-template safety for L036-interpolation: a template in a rule argument becomes
// template_string calls in the body whose part variables are inputs the body must bind,
// and a `with` carrier there must not shadow the `input` or `data` root.

import { mapChildren } from '../../core/ast.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { CODES, regoError } from '../../core/errors.js';
import { nodeAt } from '../../core/rule-tree.js';
import { collectVars, elseChain, patternVarsDeep, templateVarsOf, visit } from './walk.js';

// A `with` carrier in an argument's template whose target is the `input` or `data` root
// itself shadows that root in the arguments, which OPA refuses.
export function argShadowCheck(program) {
  for (const module of program.modules) {
    for (const rule of module.rules ?? []) {
      for (const arg of rule.args ?? []) {
        visit(arg, (n) => {
          if (n.kind !== 'Call' || n.templateWith !== true) return;
          const items = n.args[0].items;
          for (let i = 1; i < items.length; i += 2) {
            const target = items[i];
            if (target.kind === 'Ref' && target.head.kind === 'Var' && target.path.length === 0 &&
              (target.head.name === 'input' || target.head.name === 'data')) {
              throw regoError(CODES.compile, `args must not shadow ${target.head.name} (use a different variable name)`);
            }
          }
        });
      }
    }
  }
}

// The pattern variables of a term outside its templates: a template's part variables are
// inputs to it, produced by nothing that merely matches the template.
function patternVarsNoTemplate(node, out) {
  if (node === null || typeof node !== 'object') return;
  if (node.kind === 'Var') {
    out.push(node.name);
    return;
  }
  if (node.kind === 'Template' || node.kind === 'Call') return;
  mapChildren(node, (child) => {
    patternVarsNoTemplate(child, out);
    return child;
  });
}

function argTemplateVarsOf(rule) {
  const out = [];
  for (const arg of rule.args ?? []) templateVarsOf(arg, out);
  return out;
}

// A wildcard standing as a ref segment inside a part is produced by the ref's own
// iteration, so it is no input the body must bind.
function refSegWildcardsOf(rule) {
  const out = new Set();
  const scanPart = (node) => {
    visit(node, (n) => {
      if (n.kind !== 'Ref') return;
      for (const seg of n.path) if (seg.kind === 'Var' && seg.name.startsWith('_$')) out.add(seg.name);
    });
  };
  for (const arg of rule.args ?? []) {
    visit(arg, (n) => {
      if (n.kind === 'Template') for (const part of n.parts) if (typeof part !== 'string') scanPart(part);
    });
  }
  return out;
}

// The variables a body produces for an argument template's inputs: OPA's safety for the
// template_string calls an argument's templates become, whose part variables are inputs
// the body must bind — by an eq or assign pattern, a some-in, a ref segment, or a call's
// output, never by a template's own matching or a member call over an argument variable.
function producedByBody(body, known0, argVars, tree) {
  const known = new Set(known0);
  const groundable = (term) => {
    const vars = [];
    collectVars(term, vars);
    return vars.every((v) => known.has(v));
  };
  const refSegVars = (term, out) => {
    visit(term, (n) => {
      if (n.kind !== 'Ref') return;
      const headGround = n.head.kind === 'Var'
        ? n.head.name === 'data' || n.head.name === 'input' || known.has(n.head.name)
        : groundable(n.head);
      if (!headGround) return;
      for (const seg of n.path) if (seg.kind === 'Var') out.push(seg.name);
    });
  };
  const callArityOf = (call) => {
    if (call.target?.kind === 'builtin') return catalogueEntry(call.target.name)?.arity;
    if (call.target?.kind === 'function') {
      const rs = nodeAt(tree, call.target.path)?.rules;
      return rs?.rules[0]?.args?.length ?? rs?.default?.args?.length;
    }
    return undefined;
  };
  const termProductions = (term, out) => {
    refSegVars(term, out);
    visit(term, (n) => {
      if (n.kind !== 'Call') return;
      const arity = callArityOf(n);
      if (arity !== undefined && n.args.length === arity + 1 && n.args.slice(0, arity).every(groundable)) {
        patternVarsDeep(n.args[arity], out);
      }
      if (n.target?.name === 'internal.member_3' && n.args.length >= 2 && groundable(n.args[1])) {
        const vars = [];
        patternVarsDeep(n.args[0], vars);
        for (const v of vars) if (!argVars.has(v)) out.push(v);
        if (n.args.length === 3) patternVarsDeep(n.args[2], out);
      }
    });
  };
  const isBuiltin = (term, name) => term?.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === name;
  const literalProductions = (lit, out) => {
    if (lit.negated) return;
    if (!(lit.with ?? []).every((m) => groundable(m.value))) return;
    if (lit.kind === 'Expr') {
      const term = lit.term;
      if (isBuiltin(term, 'eq')) {
        const [a, b] = term.args;
        if (groundable(b)) patternVarsNoTemplate(a, out);
        if (groundable(a)) patternVarsNoTemplate(b, out);
        termProductions(a, out);
        termProductions(b, out);
      } else if (isBuiltin(term, 'assign')) {
        if (groundable(term.args[1])) patternVarsNoTemplate(term.args[0], out);
        termProductions(term.args[1], out);
      } else {
        termProductions(term, out);
      }
    } else if (lit.kind === 'SomeIn') {
      termProductions(lit.domain, out);
      if (groundable(lit.domain)) {
        patternVarsNoTemplate(lit.key, out);
        patternVarsNoTemplate(lit.value, out);
      }
    }
  };
  const runBody = (lits) => {
    let grew = true;
    while (grew) {
      grew = false;
      for (const lit of lits ?? []) {
        if (lit.kind === 'And') {
          runBody(lit.left);
          runBody(lit.right);
          continue;
        }
        if (lit.kind === 'Or' || lit.kind === 'Every' || lit.kind === 'Some') continue;
        const out = [];
        literalProductions(lit, out);
        for (const v of out) {
          if (!known.has(v)) {
            known.add(v);
            grew = true;
          }
        }
      }
    }
  };
  runBody(body);
  return known;
}

export function argUnsafeCheck(program) {
  for (const module of program.modules) {
    for (const rule of module.rules ?? []) {
      const argVars = argTemplateVarsOf(rule);
      if (argVars.length === 0) continue;
      const known0 = [];
      for (const arg of rule.args ?? []) patternVarsNoTemplate(arg, known0);
      const argVarSet = new Set(argVars);
      const segWildcards = refSegWildcardsOf(rule);
      for (const link of elseChain(rule)) {
        const known = producedByBody(link.body, known0, argVarSet, program.tree);
        for (const name of argVars) {
          if (segWildcards.has(name)) continue;
          if (!known.has(name)) {
            throw regoError(CODES.unsafeVar, `var ${name.startsWith('_$') ? '_' : name} is unsafe`);
          }
        }
      }
    }
  }
}
