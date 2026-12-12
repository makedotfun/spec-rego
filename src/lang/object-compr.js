// L028-object-compr: Object comprehensions `{k: v | body}` and their key conflict (DESIGN.md "The AST",
// "Evaluation", "Errors"). By the time this leaf's parse function is called the collections leaf has read the
// first key and value and the `|` between the value and the body, handing the pair over as one argument; the
// body and the closing brace are what remain. As with a set, a list where the body should be (`{a: b | c, d}`)
// is the union operator, which the collections leaf recovers from the parse error at the comma.
//
// Each way the body holds under the bindings around the comprehension contributes the key and value its head
// terms take there, so a variable bound outside is seen inside and nothing the body binds leaks out; a variable
// declared in the body by `:=`, `some` or `some … in` is fresh from there on, hiding an outer binding of its
// name, while a `:=`'s right side is still read under the outer bindings. The same key may be produced again with the same value, but with a different one it is OPA's conflict error,
// `object keys must be unique`, raised as soon as the second value is found; a body that never holds gives the
// empty object. Of two equal keys the first one's spelling stands and the later value, as `objectOf` builds it.

import { Env } from '../core/env.js';
import { CODES, regoError } from '../core/errors.js';
import { evalLiteral, evaluate, match } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { equal, keyOf, objectOf } from '../core/value.js';

const parseObjectCompr = (p, first, open) => {
  const body = p.at('}') ? p.fail('unexpected } token') : p.parseBody('}');
  return { kind: 'ObjectCompr', text: p.text(open), key: first[0], value: first[1], body };
};

// Every variable name bound by the pattern `term` (an object's values, never its keys).
const patternVars = (term, out = []) => {
  if (term?.kind === 'Var') out.push(term.name);
  else if (term?.kind === 'ArrayTerm') term.items.forEach((item) => patternVars(item, out));
  else if (term?.kind === 'ObjectTerm') term.entries.forEach((entry) => patternVars(entry[1], out));
  return out;
};

// `env` as a literal that declares locals should meet it: their names unbound, the rest as it was. A literal
// that declares nothing meets `env` itself.
function withoutNames(env, declared) {
  const kept = env.names().filter((name) => !declared.includes(name)).reverse();
  return kept.reduce((acc, name) => acc.bind(name, env.lookup(name)), Env.of(env.ctx));
}

function scopeFor(literal, env) {
  const declared = literal.kind === 'Some'
    ? literal.vars.map((v) => v.name)
    : literal.kind === 'SomeIn' ? [...patternVars(literal.key), ...patternVars(literal.value)] : [];
  return declared.length === 0 ? env : withoutNames(env, declared);
}

// The [target, value] of a `:=` literal, or null for any other literal.
function assignmentOf(literal) {
  const term = literal.term;
  const plain = literal.kind === 'Expr' && !literal.negated && literal.with.length === 0;
  const call = term?.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === 'assign';
  return plain && call && term.args.length === 2 ? term.args : null;
}

// The environments under which the literals from `index` on all hold, in source order. A `:=` runs here: its
// value under the bindings as they are, its target matched with the declared names unbound, so the declaration
// shadows rather than compares against an outer binding of the same name.
function* runBody(literals, env, index = 0) {
  if (index >= literals.length) yield env;
  else if (assignmentOf(literals[index]) !== null) {
    const [target, value] = assignmentOf(literals[index]);
    for (const [v, e] of evaluate(value, env)) {
      const fresh = withoutNames(e, patternVars(target));
      for (const next of match(target, v, fresh)) yield* runBody(literals, next, index + 1);
    }
  } else {
    for (const next of evalLiteral(literals[index], scopeFor(literals[index], env))) {
      yield* runBody(literals, next, index + 1);
    }
  }
}

function* evalObjectCompr(node, env) {
  const pairs = [];
  const byKey = new Map();
  const add = (key, value) => {
    const id = keyOf(key);
    if (byKey.has(id) && !equal(byKey.get(id), value)) {
      throw regoError(CODES.evalConflict, 'object keys must be unique');
    }
    byKey.set(id, value);
    pairs.push([key, value]);
  };
  for (const bound of runBody(node.body, env)) {
    for (const [key, withKey] of evaluate(node.key, bound)) {
      for (const [value] of evaluate(node.value, withKey)) add(key, value);
    }
  }
  yield [objectOf(pairs), env];
}

defineSyntax('comprehension', 'object', parseObjectCompr);
defineNode('ObjectCompr', evalObjectCompr);
