// L022-some: `some x, y`: declared locals and their scope (DESIGN.md
// "Leaves"). The declaration itself binds nothing: the literal holds once,
// yielding the environment around it unchanged, and the variables it names
// are the locals stage's (L012-assign), which renames each declared local
// apart, keeps a reference before the declaration reading the outer name,
// and refuses a declared variable nothing uses. What this leaf owns is
// reading the declaration, and handing `some … in …` over to L024-some-in.
//
// The parser core hands this leaf the `some` token. What follows is either a
// comma-separated list of variables (`some x`, `some x, y, z`), which is this
// leaf's `Some` literal, or one or two terms and `in` (`some x in xs`,
// `some k, v in xs`, `some {"foo": x} in xs`), which is L024's: its entry
// in the literal table is called with the terms already read, read tighter
// than `in` itself, and the parser standing before the comma or the `in`.
// The two forms share their first term, and a comma after it decides only
// once the term after the comma is read, so that much is read speculatively
// and backed out of when no `in` follows.

import { intercept } from '../core/eval.js';

import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

// ---- parsing ----

const isVar = (term) => term.kind === 'Var';

/** The `Some` literal of the variable list at the parser, `first` already read. */

function parseSome(p, token, first) {

  if (!isVar(first)) p.fail('expected variable');

  const vars = [first];

  while (p.accept(',')) {

    const term = p.parseTerm(11);

    if (!isVar(term)) p.fail('expected variable');

    vars.push(term);

  }

  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };

}

/** The literal at the `some` token the parser core has consumed. */

function parseSomeLiteral(p, token) {

  const mark = p.mark();

  const first = p.parseTerm(11);

  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, [first]);

  if (p.at(',')) {

    p.next();

    const second = p.parseTerm(11);

    if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, [first, second]);

    p.reset(mark);

    return parseSome(p, token, p.parseTerm(11));

  }

  return parseSome(p, token, first);

}

defineSyntax('literal', 'some', parseSomeLiteral);

// ---- evaluation ----

/** The environments under which a `some` declaration holds: `env` itself, once. */

function evalSome(literal, env) {

  return [env];

}

defineNode('Some', evalSome);

intercept('literal', 'Some', (literal, env) => evalSome(literal, env));
