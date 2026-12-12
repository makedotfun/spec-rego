// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves" and "The parser"). The literal
// declares each named variable a local of its body: from there on the name is that local, unbound until the
// body binds it, whatever an outer body, a rule or a root document had by the same name. `some x in xs` and
// `some k, v in xs` are the `some in` entry's (L024-some-in): this parse function reads the variables, and when
// `in` follows it hands the literal over to that entry, the parser standing just after `some` again; while that
// leaf is a stub the node is built here in the shape the parser core's fallback builds, so the form parses as
// it did before this leaf landed.
//
// The declaration conflicts and the shadowed root documents are scope.js's walk, run once compilation has
// passed (core/compile.js afterStages) and asked first when a later check of the core refuses a program OPA
// refuses for the declaration (onStageError, as L012-assign's checks are). The unused declaration and the
// shadowed function are already the `locals` stage's (L012-assign).

import { afterStages, onStageError } from '../core/compile.js';
import { CODES } from '../core/errors.js';
import { intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { checkSomeScope } from './some/scope.js';

// One declared variable: a name, and nothing else (`some 1` and `some x.y` are parse errors).
function declaredVar(p) {
  const token = p.peek();
  if (token.type !== 'ident') p.fail('expected variable');
  p.next();
  return { kind: 'Var', name: token.value, text: token.text };
}

// Whether the variables just read are a `some … in` iteration: `some x in …`, or `some k, v in …` where the
// comma is the pair's and not the declaration list's. The parser is left where it was either way.
function iterates(p) {
  const mark = p.mark();
  let found = false;
  if (p.accept('in')) {
    found = true;
  } else if (p.accept(',') && p.peek().type === 'ident') {
    p.next();
    found = p.at('in');
  }
  p.reset(mark);
  return found;
}

// The `some … in` node, built here while its leaf is a stub: the parser stands just after `some`.
function someIn(p, start) {
  const first = declaredVar(p);
  let key = null;
  let value = first;
  if (p.accept(',')) {
    key = first;
    value = declaredVar(p);
  }
  p.expect('in');
  const domain = p.parseTerm(0);
  return { kind: 'SomeIn', text: p.text(start), key, value, domain, negated: false, with: [] };
}

function parseSome(p, start) {
  const mark = p.mark();
  const first = declaredVar(p);
  if (iterates(p)) {
    const entry = syntaxOf('literal', 'some in');
    if (entry !== undefined) {
      p.reset(mark);
      try {
        return entry(p, start);
      } catch (err) {
        if (err?.code !== CODES.notImplemented) throw err;
        p.reset(mark);
      }
    } else {
      p.reset(mark);
    }
    return someIn(p, start);
  }
  const vars = [first];
  while (p.accept(',')) vars.push(declaredVar(p));
  return { kind: 'Some', text: p.text(start), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// The declaration itself: the declared names start unbound, shadowing any outer binding of the same name, and
// the literal holds. The core answers a `Some` literal itself, so the leaf stands in front of it (intercept);
// the node entry is the same answer for a caller that evaluates the node directly.
const declare = (literal, env) => [env.without(literal.vars.map((v) => v.name))];

defineNode('Some', declare);
intercept('literal', 'Some', (literal, env) => declare(literal, env));

afterStages(checkSomeScope);

// OPA rewrites the locals before it looks for conflicting rules, undefined functions, unsafe variables,
// recursion or types: a program the declaration conflicts refuse is refused by them, whatever a later check of
// the core says of it.
const LATER = new Set(['rego_unsafe_var_error', 'rego_type_error', 'rego_recursion_error']);

onStageError((name, error, program) => {
  if (name === 'modules' && LATER.has(error?.code)) checkSomeScope(program);
  // An unused declaration is reported only when no declaration conflict stands (`x := 1; some x` is the
  // conflict, not the unused local), so that refusal of the `locals` stage is asked after this walk.
  if (name === 'locals' && /^declared var .* unused$/.test(error?.message ?? '')) checkSomeScope(program);
});
