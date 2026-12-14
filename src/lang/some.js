// L022-some: `some x, y`, declared locals and their scope (DESIGN.md "Leaves").
// A `some` literal declares its variables as locals of its body: they shadow a
// variable of the same name around the body, the rule head sees them, and a later
// `:=`, a second `some` or a use before the declaration is the compile error the
// locals and declarations stages report. The declaration itself binds nothing and
// holds once; the variables are bound by the literals that follow, a ref that
// iterates over them included (`some foo; foo == input.foos[foo]`, whose operands
// some/args.js evaluates binding-first). OPA removes the declaration from a query,
// so it is no expression of the result; a `some input` or `some data` shadows the
// root document in its scope (some/roots.js). When `in` follows the variables, or
// the first term is a pattern, the literal is `some … in` and its own leaf reads it.

import { afterStages } from '../core/compile.js';
import { Env } from '../core/env.js';
import { intercept } from '../core/eval.js';
import { defineNode, defineSyntax, ruleOf, syntaxOf } from '../core/registry.js';
import { evalCall } from './some/args.js';
import { checkRoots, rewriteRoots } from './some/roots.js';

// The `some … in` entry, handed the literal when it is no declaration: the parser
// stands right after the `some` token and the entry reads its terms and domain.
function someIn(p, token) {
  const entry = syntaxOf('literal', 'some in');
  if (entry === undefined) p.fail('unexpected some keyword');
  return entry(p, token);
}

function varTerm(p) {
  const tok = p.next();
  const name = tok.value === '_' ? p.freshWildcard() : tok.value;
  return { kind: 'Var', name, text: tok.text };
}

// Operators that make the first variable the start of a `some … in` pattern term
// (`some x[0] in xs`, `some x + 1 in xs`) rather than a declaration.
const PATTERN_FOLLOWS = new Set(['[', '(', '.', '+', '-', '*', '/', '%', '&', '|']);

// The literal after its `some` token: a declaration of one or more variables, or
// `some … in` when a pattern or an `in` follows. A `with` modifier may not follow
// a declaration, as OPA reads it.
function parseSome(p, token) {
  if (p.peek().type !== 'ident') return someIn(p, token);
  let count = 1;
  let at = 0;
  while (p.peek(at + 1).value === ',' && p.peek(at + 2).type === 'ident') {
    at += 2;
    count += 1;
  }
  const after = p.peek(at + 1);
  if (after.value === 'in' && count <= 2) return someIn(p, token);
  if (after.value === ',' && count === 1) return someIn(p, token);
  if (count === 1 && PATTERN_FOLLOWS.has(after.value)) return someIn(p, token);
  const vars = [varTerm(p)];
  while (p.accept(',')) {
    if (p.peek().type !== 'ident') p.fail('expected variable');
    vars.push(varTerm(p));
  }
  if (p.at('with')) p.fail('unexpected with keyword');
  if (p.at('in')) p.fail('unexpected in keyword');
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// The env `env` with `names` unbound: a declared local shadows the variable of its
// name around the body, so nothing bound there is read for it.
function cleared(env, names) {
  const frames = [];
  let dropped = false;
  for (let frame = env.frame; frame !== null; frame = frame.next) {
    if (names.has(frame.name)) dropped = true;
    else frames.push(frame);
  }
  if (!dropped) return env;
  let chain = null;
  for (let i = frames.length - 1; i >= 0; i--) {
    chain = { name: frames[i].name, value: frames[i].value, next: chain };
  }
  return new Env(env.ctx, chain);
}

function* evalSome(literal, env) {
  yield cleared(env, new Set(literal.vars.map((v) => v.name)));
}

defineNode('Some', evalSome);

// The evaluation core answers a `Some` literal itself, with the env as it stands;
// this stands in front of it, as the binding-first call order stands in front of a
// call's own evaluation.
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));
intercept('node', 'Call', evalCall);

// A declared root document is written as its variable before any stage resolves
// names, through the complete leaf's prepare step, as the every leaf names its
// loop variables apart there.
const complete = ruleOf('complete');
if (complete !== null && typeof complete === 'object') {
  const { prepare } = complete;
  complete.prepare = (program) => {
    rewriteRoots(program);
    prepare?.(program);
  };
}

// OPA's query holds no `some` declaration: it is no expression of the result, and
// the variables it declares are bound and shown by the literals that use them.
afterStages((program) => {
  checkRoots(program);
  program.query = program.query.filter((literal) => literal.kind !== 'Some');
});
