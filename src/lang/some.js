// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). The
// declaration itself binds nothing: it marks the names as locals of the body, apart from
// every other name, which the `locals` stage (L012-assign) rewrites and checks — a name
// declared twice, assigned above, or never used is its compile error (`var x declared
// above`, `declared var x unused`), in OPA v1.23.0's words. What this leaf adds is the
// reading of the literal as OPA's parseSome reads it: `some` followed by variables
// separated by commas, and nothing else — a term that is no variable is a parse error
// (`expected var`). When `in` follows the first term, or the second of a comma pair, the
// literal is membership iteration instead (L024-some-in): the terms before the `in` may
// then be patterns (`some {"foo": x} in xs`, `some "foo", x in obj`), so they are read as
// terms tighter than `in` and handed to that leaf's entry with the parser standing before
// the `in`.
//
// A declared local is bound by the literals after it, as any local is: `some foo` then
// `foo == input.foos[foo]` binds foo to the index whose element it equals. That last step
// is OPA's rewriteEquals stage: in a module (never in a query) a literal `a == b` is
// rewritten to the unification `a = b` after the safety check has judged `==` as the
// output-less builtin it is, so `some x; x == 1` stays unsafe while the fixpoint above
// binds. The rewrite here runs after every stage, over module bodies only, and changes
// only the call's target; the literal's text stands as written.

import { walk } from '../core/ast-walk.js';
import { afterStages } from '../core/compile.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX, ROOT_DOCUMENTS } from '../core/syntax.js';

// Operands bind tighter than `in`: the landed parseTerm(min) keeps operators of power >= min.
const POWER = INFIX.in.power + 1;

// A bare root document (`some input`) is read by the term parser as a ref; as a declared
// name it is the variable, as OPA's parseVar reads it.
const asVar = (term) => (term.kind === 'Ref' && term.path.length === 0
  && term.head.kind === 'Var' && ROOT_DOCUMENTS.includes(term.head.name)
  ? { kind: 'Var', name: term.head.name, text: term.text }
  : term);

function parseSome(p, token) {
  const first = asVar(p.parseTerm(POWER));
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, [first]);
  const vars = [first];
  while (p.accept(',')) {
    const term = asVar(p.parseTerm(POWER));
    if (vars.length === 1 && p.at('in')) return syntaxOf('literal', 'some in')(p, token, [first, term]);
    vars.push(term);
  }
  for (const term of vars) {
    if (term.kind !== 'Var') p.fail('expected var');
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// The declaration holds under every env and binds nothing itself.
defineNode('Some', (literal, env) => [env]);

// OPA's rewriteEquals, over the modules of a compiled program: a literal call of `equal`
// becomes a call of `eq` (unification), its text unchanged.
function rewriteEquals(modules) {
  walk(modules, (node) => {
    if (node.kind !== 'Expr') return;
    const term = node.term;
    if (term.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === 'equal') {
      term.target = { kind: 'builtin', name: 'eq' };
    }
  });
}

// A root document declared by `some` (`some input; input = 1`) is a local of the body:
// every bare mention of the name in that rule (or query) reads as the variable, as the
// locals stage's own renaming would have it. The stages check a copy and leave the
// program's names as written, so the reading is fixed here, after them.
function declareRoots(roots) {
  const declared = new Set();
  walk(roots, (node) => {
    if (node.kind === 'Some') {
      for (const v of node.vars) if (ROOT_DOCUMENTS.includes(v.name)) declared.add(v.name);
    }
  });
  if (declared.size === 0) return;
  walk(roots, (node) => {
    if (node.kind === 'Ref' && node.path.length === 0 && node.head.kind === 'Var' && declared.has(node.head.name)) {
      node.kind = 'Var';
      node.name = node.head.name;
      delete node.head;
      delete node.path;
    }
  });
}

afterStages((program) => {
  rewriteEquals(program.modules);
  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) declareRoots([link]);
    }
  }
  declareRoots(program.query);
});
