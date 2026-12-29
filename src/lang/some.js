// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). The literal
// declares its variables as locals of the body it stands in: the locals stage (L012-assign)
// renames them apart from every other name, and evaluation binds nothing itself, so the
// literal holds once, with the environment unchanged. When `in` follows the first term, or
// the second after a comma, the literal is `some … in` instead: this entry reads those terms
// (patterns, not only variables, read tighter than `in` itself) and hands over to the
// `some in` entry (L024-some-in), as DESIGN.md "The parser" says. A declaration's variables
// must be variables: anything else is a parse error, as in OPA.
//
// A declared variable is bound by the literals after it, a ref that names it in its path
// included: `some foo; foo == input.foos[foo]` binds foo to 1 in OPA, whose dynamic-term
// rewrite evaluates the ref before the comparison reads foo. The core evaluates a call's
// arguments left to right, so a comparison whose left side reads a declared variable that
// only its right side's ref path binds is turned around once every stage has passed (the
// literal's text stands as written); `==` and `!=` read the same either way.

import { afterStages } from '../core/compile.js';
import { intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX } from '../core/syntax.js';

// Operands bind tighter than `in`: the landed parseTerm(min) keeps operators of power >= min.
const POWER = INFIX.in.power + 1;

function parseSome(p, token) {
  const first = p.parseTerm(POWER);
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, [first]);
  const vars = [first];
  while (p.accept(',')) {
    vars.push(p.parseTerm(POWER));
    if (vars.length === 2 && p.at('in')) return syntaxOf('literal', 'some in')(p, token, vars);
  }
  for (const v of vars) {
    if (v.kind !== 'Var') p.fail('expected variable');
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

function* evalSome(literal, env) {
  yield env;
}

defineNode('Some', evalSome);

// The core this leaf lands over answers Some literals itself; this stands in front of it.
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

const CLOSURES = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const SYMMETRIC = new Set(['equal', 'neq']);

// The declared names `term` reads (outside a ref's path, where a name is bound by the ref's
// iteration instead) and the declared names a ref path in it binds, as [reads, binds].
function declaredIn(term, declared, inPath, reads, binds) {
  if (Array.isArray(term)) {
    for (const x of term) declaredIn(x, declared, inPath, reads, binds);
    return;
  }
  if (term === null || typeof term !== 'object' || CLOSURES.has(term.kind)) return;
  if (term.kind === 'Var') {
    if (declared.has(term.name)) (inPath ? binds : reads).add(term.name);
    return;
  }
  if (term.kind === 'Ref') {
    declaredIn(term.head, declared, false, reads, binds);
    declaredIn(term.path, declared, true, reads, binds);
    return;
  }
  for (const [field, value] of Object.entries(term)) {
    if (field !== 'target') declaredIn(value, declared, inPath, reads, binds);
  }
}

// A comparison literal that must be turned around for its declared variable to be bound
// before it is read: its left side reads a name only a ref path on its right binds.
function turnAround(literal, declared) {
  const term = literal.term;
  if (literal.kind !== 'Expr' || term?.kind !== 'Call' || term.args.length !== 2) return;
  if (!SYMMETRIC.has(term.target?.name)) return;
  const reads = new Set();
  const binds = new Set();
  declaredIn(term.args[0], declared, false, reads, new Set());
  declaredIn(term.args[1], declared, false, new Set(), binds);
  if ([...reads].some((name) => binds.has(name))) term.args.reverse();
}

const isLiteral = (x) => x !== null && typeof x === 'object' && typeof x.kind === 'string' && 'negated' in x && 'with' in x;
const isBody = (x) => Array.isArray(x) && x.length > 0 && x.every(isLiteral);

// Every body under `node`, with the names the `some` literals around it declare: a body's
// own declarations hold for the literals after them and for everything nested in those.
function visit(node, declared) {
  if (isBody(node)) {
    const scope = new Set(declared);
    for (const literal of node) {
      turnAround(literal, scope);
      visit(literal, scope);
      if (literal.kind === 'Some') for (const v of literal.vars) scope.add(v.name);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const x of node) visit(x, declared);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  for (const [field, value] of Object.entries(node)) {
    if (field !== 'target') visit(value, declared);
  }
}

afterStages((program) => {
  visit(program.modules, new Set());
  visit(program.query, new Set());
});
