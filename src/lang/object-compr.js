// L028-object-compr: Object comprehensions `{k: v | body}` and their key conflict
// (DESIGN.md "Evaluation").
//
// For every env the body holds under, the key and value terms give an entry; an entry whose key
// or value is undefined there contributes nothing. Two entries with equal keys and equal values
// are one entry; equal keys with differing values are OPA's `object keys must be unique`
// conflict. The body captures the bindings where the comprehension stands, except the names it
// declares itself (`some`, a `:=` target), which shadow outer bindings; nothing it binds leaks
// out, and the object is always defined, empty when the body never holds.

import { Env } from '../core/env.js';
import { CODES, regoError } from '../core/errors.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { equal, objectOf } from '../core/value.js';

function parseObjectCompr(p, first, open) {
  const [key, value] = first;
  return { kind: 'ObjectCompr', text: p.text(open), key, value, body: p.parseBody('}') };
}

function collectPattern(term, names) {
  if (term.kind === 'Var') names.add(term.name);
  else if (term.kind === 'ObjectTerm') {
    for (const entry of term.entries) collectPattern(entry[1], names);
  } else if (Array.isArray(term.items)) {
    for (const item of term.items) collectPattern(item, names);
  }
}

function bodyEnv(body, env) {
  const declared = new Set();
  for (const literal of body) {
    if (literal.kind === 'Some') for (const v of literal.vars) declared.add(v.name);
    else if (literal.term?.target?.name === 'assign') collectPattern(literal.term.args[0], declared);
  }
  if (declared.size === 0) return env;
  let inner = Env.of(env.ctx);
  for (const name of [...env.names()].reverse()) {
    if (!declared.has(name)) inner = inner.bind(name, env.lookup(name));
  }
  return inner;
}

function* evalObjectCompr(node, env) {
  const pairs = [];
  for (const e of evalBody(node.body, bodyEnv(node.body, env))) {
    for (const [key, e1] of evaluate(node.key, e)) {
      for (const [value] of evaluate(node.value, e1)) {
        const prior = pairs.find(([k]) => equal(k, key));
        if (prior !== undefined && !equal(prior[1], value)) {
          throw regoError(CODES.evalConflict, 'object keys must be unique');
        }
        if (prior === undefined) pairs.push([key, value]);
      }
    }
  }
  yield [objectOf(pairs), env];
}

defineSyntax('comprehension', 'object', parseObjectCompr);
defineNode('ObjectCompr', evalObjectCompr);
