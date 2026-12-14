// L027-set-compr: Set comprehensions `{t | body}` (DESIGN.md "Evaluation").
//
// As an array comprehension, but the head term's values form a set: equal values are one element,
// and the set stands in compare order however the body found them. The body sees the bindings
// where the comprehension stands (a variable bound outside is captured), save the names it
// declares itself with `some` or `:=`, which shadow any outer binding; nothing it binds leaks
// out, and the set is always defined, empty when the body never holds or the head is undefined
// under every env it holds under.

import { Env } from '../core/env.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { setOf } from '../core/value.js';

function parseSetCompr(p, first, open) {
  return { kind: 'SetCompr', text: p.text(open), term: first, body: p.parseBody('}') };
}

// Variables a `:=` target binds, walking a composite pattern's element and value positions.
function targetVars(term, into) {
  const children = term.kind === 'ObjectTerm'
    ? term.entries.map((entry) => entry[1])
    : term.items ?? [];
  if (term.kind === 'Var') into.push(term.name);
  else for (const child of children) targetVars(child, into);
}

function ownLocals(body) {
  const names = [];
  for (const literal of body) {
    if (literal.kind === 'Some') names.push(...literal.vars.map((v) => v.name));
    else if (literal.term?.target?.name === 'assign') targetVars(literal.term.args[0], names);
  }
  return new Set(names);
}

function* headValues(node, env) {
  const own = ownLocals(node.body);
  const start = own.size === 0
    ? env
    : env.names().filter((name) => !own.has(name)).reverse()
      .reduce((e, name) => e.bind(name, env.lookup(name)), Env.of(env.ctx));
  for (const e of evalBody(node.body, start)) {
    for (const [value] of evaluate(node.term, e)) yield value;
  }
}

function* evalSetCompr(node, env) {
  yield [setOf([...headValues(node, env)]), env];
}

defineSyntax('comprehension', 'set', parseSetCompr);
defineNode('SetCompr', evalSetCompr);
