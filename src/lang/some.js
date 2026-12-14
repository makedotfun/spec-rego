// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves").
// A `some` literal declares its variables in the body it stands in: they shadow
// a rule, an import or a root document of the same name, the body's head sees
// them, and a nested body sees them unless it declares the name again. The
// declaration itself binds nothing and is no expression of a query's result:
// OPA's query answer lists the literals around it, never the `some`. Its
// errors are the locals and declarations stages' (a variable declared twice,
// referenced or assigned above, declared and unused, an argument redeclared),
// which already read a `Some` literal; what this leaf adds is the parse, the
// scope a root document's name or a braced operand needs (some/scope.js), and
// the fixpoint reading of a call a declared variable stands in
// (some/call-order.js: `foo == input.foos[foo]` iterates the ref).
//
// The parse reads the first two terms tighter than `in`, as `some … in`'s entry
// expects: when `in` follows them the literal is that entry's, patterns and
// all (`some [a, b] in xs`, `some "k", v in obj`); when it does not, every
// term read must be a variable, and a `with` after the declaration is the
// parse error OPA gives it.

import { afterStages, onStageError } from '../core/compile.js';
import { intercept } from '../core/eval.js';
import { defineNode, defineSyntax, ruleOf, syntaxOf } from '../core/registry.js';
import { ROOT_DOCUMENTS } from '../core/syntax.js';
import { callInBindingOrder } from './some/call-order.js';
import { checkUnusedRoots, readySomeScopes } from './some/scope.js';

// A term read after `some` as the variable it declares: a variable, or a bare
// root document (`some input` declares a local of that name).
function asVariable(p, term) {
  if (term.kind === 'Var') return term;
  if (term.kind === 'Ref' && term.path.length === 0 && ROOT_DOCUMENTS.includes(term.head.name)) {
    return { kind: 'Var', name: term.head.name, text: term.text };
  }
  return p.fail('expected var');
}

function parseSome(p, token) {
  const terms = [p.parseTerm(11)];
  if (p.accept(',')) terms.push(p.parseTerm(11));
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, terms);
  while (p.accept(',')) terms.push(p.parseTerm(11));
  if (p.at('in')) p.fail('unexpected in keyword');
  if (p.at('with')) p.fail('unexpected with keyword');
  return {
    kind: 'Some',
    text: p.text(token),
    vars: terms.map((term) => asVariable(p, term)),
    negated: false,
    with: [],
  };
}

defineSyntax('literal', 'some', parseSome);

// The declaration holds under every env and binds nothing; the variables it
// names are bound by the literals around it, as safety reorders them.
defineNode('Some', (_literal, env) => [env]);
intercept('literal', 'Some', (_literal, env) => [env]);

// A call a later argument's ref binds a bare variable argument of is read in
// binding order; every other call is the evaluator's.
intercept('node', 'Call', (call, env, next) => callInBindingOrder(call, env) ?? next());

// The scopes a `some` declaration needs are readied before any stage resolves
// a name, chained over the prepare the complete leaf registered.
const complete = ruleOf('complete');
const prepare = complete.prepare;
complete.prepare = (program) => {
  readySomeScopes(program);
  prepare?.(program);
};

// A variable named apart in a braced operand is reported as it is written.
onStageError((_stage, error) => {
  if (!Array.isArray(error?.errors)) return false;
  const errors = error.errors.map(({ code, message }) => ({ code, message: message.replace(/\$l\d+/g, '') }));
  Object.assign(error, { errors, message: errors[0].message });
  return false;
});

// The declaration is no expression of the query's answer.
afterStages((program) => {
  checkUnusedRoots(program);
  program.query = program.query.filter((literal) => literal.kind !== 'Some');
});
