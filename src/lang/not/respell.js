// L021-not: the program spelled for the compile core's own checks. When the core's safety check refuses a
// program OPA accepts (a producer standing after the negation that needs it, a `not { … }` body, an operand
// scope), the checks are asked again over a copy spelled in terms they know: bodies reordered, a `not` body
// as a negated literal over the variables it needs from outside followed by its own literals with the
// variables it binds renamed apart, an `and`/`or` operand likewise. The renaming keeps every call and
// declaration of the original in front of the later check families, under a name of its own.

import { bodyAnalysis } from './safety.js';

function renameVars(node, renames) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item) => renameVars(item, renames));
    return;
  }
  if (node.kind === 'Var' && renames.has(node.name)) node.name = renames.get(node.name);
  for (const [field, value] of Object.entries(node)) {
    if (field === 'target') continue;
    if (node.kind === 'Call' && field === 'fn') continue;
    renameVars(value, renames);
  }
}

const varTerm = (name) => ({ kind: 'Var', name, text: name });
const arrayOfVars = (names) => ({ kind: 'ArrayTerm', items: names.map(varTerm), text: '' });
const exprOf = (term, negated, like) => ({
  kind: 'Expr', term, negated, with: like?.with ?? [], text: like?.text ?? '',
});

class Respeller {
  constructor(tree) {
    this.tree = tree;
    this.count = 0;
    this.renamed = new Map();
  }

  fresh(source) {
    const name = `_$r${this.count}`;
    this.count += 1;
    this.renamed.set(name, source);
    return name;
  }

  // `body` with the variables it binds renamed apart, as literals of the body around it.
  expandBody(body, bound) {
    const analysis = bodyAnalysis(body, bound, this.tree);
    const inside = new Set([...analysis.bound].filter((v) => !bound.has(v)));
    for (const lit of body) {
      if (lit.kind === 'Some') lit.vars.forEach((v) => inside.add(v.name));
      if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
        for (const t of [lit.key, lit.value]) {
          const vars = [];
          collectPatternVars(t, vars);
          vars.forEach((v) => inside.add(v));
        }
      }
    }
    const renames = new Map([...inside].map((v) => [v, this.fresh(v)]));
    renameVars(body, renames);
    return this.processBody(body, bound);
  }

  expandLiteral(lit, bound) {
    if (lit.kind === 'Not') {
      const { requiredOutside } = bodyAnalysis(lit.body, bound, this.tree);
      return [exprOf(arrayOfVars(requiredOutside), true, lit), ...this.expandBody(lit.body, bound)];
    }
    if (lit.kind === 'And' || lit.kind === 'Or') {
      const need = new Set();
      for (const side of [lit.left, lit.right]) {
        bodyAnalysis(side, bound, this.tree).requiredOutside.forEach((v) => need.add(v));
      }
      const out = [exprOf(arrayOfVars([...need]), false, lit)];
      for (const side of [lit.left, lit.right]) out.push(...this.expandBody(side, bound));
      return out;
    }
    if (lit.kind === 'Every') {
      const init = bodyAnalysis([lit], bound, this.tree).bound;
      for (const t of [lit.key, lit.value]) {
        const vars = [];
        collectPatternVars(t, vars);
        vars.forEach((v) => init.add(v));
      }
      lit.body = this.processBody(lit.body, init);
      return [lit];
    }
    return [lit];
  }

  processBody(body, bound) {
    const { order } = bodyAnalysis(body, bound, this.tree);
    const out = [];
    const running = new Set(bound);
    for (const lit of order) {
      out.push(...this.expandLiteral(lit, running));
      bodyAnalysis([lit], running, this.tree).bound.forEach((v) => running.add(v));
    }
    return out;
  }

  processRule(rule) {
    for (let link = rule; link !== null && link !== undefined; link = link.else) {
      const initial = new Set();
      for (const arg of link.args ?? []) {
        const vars = [];
        collectPatternVars(arg, vars);
        vars.forEach((v) => initial.add(v));
      }
      link.body = this.processBody(link.body, initial);
    }
  }
}

function collectPatternVars(term, out) {
  if (term === null || typeof term !== 'object') return;
  if (term.kind === 'Var') out.push(term.name);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') term.items.forEach((t) => collectPatternVars(t, out));
  else if (term.kind === 'ObjectTerm') term.entries.forEach(([, v]) => collectPatternVars(v, out));
}

/**
 * The copy `program` ({modules, query, tree}) respelled for the core's checks. Answers the map from each
 * renamed variable to its source name, so an error message can be read back in source names.
 */
export function respellProgram(program) {
  const respeller = new Respeller(program.tree);
  for (const mod of program.modules) for (const rule of mod.rules) respeller.processRule(rule);
  program.query = respeller.processBody(program.query, new Set());
  return respeller.renamed;
}
