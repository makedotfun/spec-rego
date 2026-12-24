// L022-some: `some x, y`, declared locals and their scope (DESIGN.md "Leaves"). The
// declaration itself binds nothing: it makes its variables locals of the body, shadowing
// any outer name, and the locals and declarations stages hold its errors (`var x declared
// above`, `var x assigned above`, `declared var x unused`, a reference above it). What
// binds a declared local is the body around it, as any local: a unification, a call's
// output, or a ref that indexes by it, which iterates. That last is the fixpoint OPA's
// compiler reaches by taking dynamic terms out of a literal before safety reorders the
// body (`some foo; foo == input.foos[foo]`), and ./some/hoist.js does the taking out:
// after the stages for a body safety already ordered, and, when safety refuses a body
// whose literals bind each other's variables only through their refs
// (`a == xs[b]; b == ys[a]`), on a copy first, so the refusal stands unless the taken-out
// body is safe as OPA finds it.
//
// `some` also opens `some x in xs`: the terms before `in` are patterns, not only
// variables (`some {"foo": x} in xs`, `some "foo", x in obj`), read tighter than `in`
// itself, and handed to the `some in` entry (L024-some-in) when `in` follows one or two
// of them. Without `in`, every term must be a variable.

import { afterStages, onStageError } from '../core/compile.js';
import { CODES } from '../core/errors.js';
import { defineNode, defineSyntax, stageOf, syntaxOf } from '../core/registry.js';
import { copyOf } from '../core/respell.js';
import { hoistSomeDynamics } from './some/hoist.js';

// Operands bind tighter than `in`: the parser keeps operators of power at least the
// minimum it is given, and `in` has power 10.
const POWER = 11;

// A bare root document read as a term is the variable `some` declares (`some input`).
const asVariable = (term) => (term.kind === 'Ref' && term.path.length === 0
  ? { kind: 'Var', name: term.head.name, text: term.text }
  : term);

// `some` with its token consumed: one or two terms and an `in` is `some … in`; otherwise
// a list of variables, each declared.
function parseSome(p, token) {
  const terms = [p.parseTerm(POWER)];
  while (p.accept(',')) terms.push(p.parseTerm(POWER));
  if (p.at('in')) {
    if (terms.length > 2) p.fail('expected at most two terms before "in"');
    const someIn = syntaxOf('literal', 'some in');
    if (someIn !== undefined) return someIn(p, token, terms);
    p.next();
    const domain = p.parseTerm(0);
    const [key, value] = terms.length === 2 ? terms : [null, terms[0]];
    return { kind: 'SomeIn', text: p.text(token), key, value, domain, negated: false, with: [] };
  }
  const vars = terms.map(asVariable);
  if (vars.some((variable) => variable.kind !== 'Var')) p.fail('expected variable after "some"');
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// The declaration holds once, binding nothing; the body binds its variables.
defineNode('Some', function* evalSome(node, env) {
  yield env;
});

// A body safety ordered still reads a call's arguments in the order written, so the
// dynamic terms that mention a `some` variable are taken out once the stages have passed.
afterStages((program) => {
  hoistSomeDynamics(program);
});

// Safety refuses a chain of literals that bind each other's `some` variables only through
// their refs, because it reads each literal whole. Taken out, the refs are literals of
// their own and safety orders them first, as OPA's RewriteDynamicTerms leaves them. The
// refusal is OPA's unless a copy of the program, taken out, passes safety whole; then the
// program itself is taken out and checked, and the stages after safety run as usual.
onStageError((stage, error, program) => {
  if (stage !== 'safety' || error?.code !== CODES.unsafeVar || program.tree === null) return false;
  const safety = stageOf('safety');
  if (safety === undefined) return false;
  const copy = { modules: copyOf(program.modules), query: copyOf(program.query), tree: program.tree };
  if (!hoistSomeDynamics(copy, false)) return false;
  try {
    safety(copy);
  } catch {
    return false;
  }
  hoistSomeDynamics(program, true, true);
  // The copy's safety ordered the modules and judged the query; the program's query is
  // sequenced inside its literals, which safety reads whole, so only its modules are
  // ordered here.
  safety({ modules: program.modules, query: [], tree: program.tree });
  return true;
});
