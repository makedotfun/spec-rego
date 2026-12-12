// L028-object-compr: Object comprehensions `{k: v | body}` and their key conflict. Its row is in
// DESIGN.md "Leaves".
//
// A closed scope over its body, as the other comprehensions: names declared inside (by `:=` or `some`)
// shadow outer bindings, captured names keep their outer values, and no inner binding escapes. The
// value holds one entry for each way the body holds, the key and value terms evaluated under that row;
// a row whose key or value is undefined contributes nothing. Two rows giving one key two different
// values are OPA's `eval_conflict_error`, "object keys must be unique"; the same key with the same
// value again is one entry. An empty body is a parse error, as in OPA.

import { Env } from '../core/env.js';
import { CODES, regoError } from '../core/errors.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { equal, objectOf } from '../core/value.js';

// The variables a declaration target binds: a variable, or the variables of a composite pattern.
function boundBy(term, out) {
  if (term?.kind === 'Var') out.add(term.name);
  else if (term?.kind === 'ArrayTerm' || term?.kind === 'SetTerm') {
    for (const item of term.items) boundBy(item, out);
  } else if (term?.kind === 'ObjectTerm') {
    for (const entry of term.entries) boundBy(entry[1], out);
  } else if (term?.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var'
    && term.head.name !== 'data' && term.head.name !== 'input') {
    out.add(term.head.name);
  }
}

function localNames(body, out = new Set()) {
  for (const literal of body) {
    if (literal.kind === 'Some') literal.vars.forEach((v) => out.add(v.name));
    else if (literal.kind === 'And' || literal.kind === 'Or') {
      localNames(literal.left, out);
      localNames(literal.right, out);
    } else if (literal.kind === 'Expr' && literal.term?.kind === 'Call'
      && (literal.term.infix === ':=' || (literal.term.target?.name === 'assign' && literal.term.target?.kind === 'builtin'))) {
      boundBy(literal.term.args[0], out);
    }
  }
  return out;
}

function innerEnv(env, names) {
  if (names.size === 0) return env;
  const kept = [];
  for (let f = env.frame; f !== null; f = f.next) if (!names.has(f.name)) kept.push(f);
  return kept.reduceRight((acc, f) => acc.bind(f.name, f.value), Env.of(env.ctx));
}

function* evalObjectCompr(node, env) {
  const pairs = [];
  for (const e of evalBody(node.body, innerEnv(env, localNames(node.body)))) {
    for (const [key, e1] of evaluate(node.key, e)) {
      for (const [value] of evaluate(node.value, e1)) {
        const clash = pairs.find(([k, v]) => equal(k, key) && !equal(v, value));
        if (clash !== undefined) throw regoError(CODES.evalConflict, 'object keys must be unique');
        if (!pairs.some(([k]) => equal(k, key))) pairs.push([key, value]);
      }
    }
  }
  yield [objectOf(pairs), env];
}

// `{key: value | body}`: the `|` is consumed, `[key, value]` read, `open` the `{` token.
function parseObjectCompr(p, pair, open) {
  const body = p.parseBody('}');
  if (body.length === 0) p.fail('unexpected } token');
  return { kind: 'ObjectCompr', text: p.text(open), key: pair[0], value: pair[1], body };
}

defineSyntax('comprehension', 'object', parseObjectCompr);
defineNode('ObjectCompr', evalObjectCompr);
