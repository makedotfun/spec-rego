// L026-array-compr: Array comprehensions `[t | body]` (DESIGN.md "Evaluation").
//
// The body runs under the bindings where the comprehension stands, so a variable bound outside it
// is captured; a variable the body itself declares (a `some`, a `:=` target) is the comprehension's
// own, apart from any outer binding of its name, and nothing the body binds leaks out. For every
// env the body holds under, the head term's values stand in the array in the order they are found,
// duplicates kept; a head term undefined under an env contributes nothing for that env. The array
// itself is always defined, empty when the body never holds.

import { Env } from '../core/env.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

// The `[` and the head term are read, `|` consumed: the body up to `]` is this leaf's to read. A
// body that is no body but a list (`[a | b, c]`) fails here as a parse error at the comma, and
// the composite's parser then reads the `|` as the operator it is.
function parseArrayCompr(p, first, open) {
  const body = p.parseBody(']');
  return { kind: 'ArrayCompr', text: p.text(open), term: first, body };
}

// The names a pattern term declares: its variables, an object's values' variables.
function patternNames(term, out) {
  if (term.kind === 'Var') out.add(term.name);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) patternNames(item, out);
  } else if (term.kind === 'ObjectTerm') {
    for (const [, value] of term.entries) patternNames(value, out);
  }
}

// The names `body` declares as its own locals: a `some`'s variables and a `:=` target's.
function declaredNames(body) {
  const out = new Set();
  for (const literal of body) {
    if (literal.kind === 'Some') for (const v of literal.vars) out.add(v.name);
    else if (literal.kind === 'Expr' && literal.term.kind === 'Call'
      && literal.term.target?.kind === 'builtin' && literal.term.target.name === 'assign') {
      patternNames(literal.term.args[0], out);
    }
  }
  return out;
}

// `env` without the bindings of the names the comprehension declares itself.
function captured(env, declared) {
  if (declared.size === 0) return env;
  let out = Env.of(env.ctx);
  for (const name of env.names().reverse()) {
    if (!declared.has(name)) out = out.bind(name, env.lookup(name));
  }
  return out;
}

function* evalArrayCompr(node, env) {
  const items = [];
  const inner = captured(env, declaredNames(node.body));
  for (const e of evalBody(node.body, inner)) {
    for (const [value] of evaluate(node.term, e)) items.push(value);
  }
  yield [arrayOf(items), env];
}

defineSyntax('comprehension', 'array', parseArrayCompr);
defineNode('ArrayCompr', evalArrayCompr);
