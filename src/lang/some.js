// L022-some: `some x, y` declares local variables for the rest of the body
// (DESIGN.md "Leaves"). The declaration itself always holds exactly once and
// binds nothing: the locals stage (L012-assign) renames each declared variable
// apart from every other name in scope, so later literals bind and read the
// renamed variable, and the declaration errors (a variable declared twice, an
// unused declaration, a name shadowed above) are that stage's and
// L032-declarations'. When `in` follows the first one or two terms, the
// literal is `some … in` (L024-some-in) instead: the terms read here are its
// key/value patterns, which need not be variables, so they are read as terms
// tighter than `in` and handed over untouched.

import { intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

// Operands bind tighter than `in`: the landed parseTerm(min) keeps operators
// of power >= min, and `in` itself has power 10.
const POWER = 11;

function parseSome(p, token) {
  if (p.peek() === token) p.next();
  const terms = [p.parseTerm(POWER)];
  while (p.accept(',')) {
    // A third term before `in` is no `some … in`: OPA reads at most a key and
    // a value there, so `some x, y, z in xs` is a parse error, as is a
    // trailing comma (the next parseTerm refuses what follows it).
    terms.push(p.parseTerm(POWER));
    if (terms.length > 2 && p.at('in')) p.fail('expected `x[, y] in xs` expression');
  }
  if (p.at('in')) {
    const someIn = syntaxOf('literal', 'some in');
    if (someIn === undefined) p.fail('unexpected "in" token');
    return someIn(p, token, terms);
  }
  for (const term of terms) {
    if (term.kind !== 'Var') p.fail('expected variable');
  }
  return { kind: 'Some', text: p.text(token), vars: terms, negated: false, with: [] };
}

// A declaration holds once, under the env it was reached with: binding is the
// work of the literals that follow it.
function* evalSome(literal, env) {
  yield env;
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);

// The core this leaf lands over answers a `Some` literal itself; this stands
// in front of it, as the other landed literal leaves do.
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));
