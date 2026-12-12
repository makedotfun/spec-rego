// L026-array-compr: Array comprehensions `[t | body]`. Its row is in DESIGN.md "Leaves".
//
// The collections leaf reads the head term and the `|`; this leaf reads the body that follows, up to the `]`, and
// evaluates the comprehension. The body runs under the environment around the comprehension, so a variable bound
// there is captured and read inside, while every variable the body binds is local to it: the comprehension yields
// exactly one value, the array of the head term's value under each solution of the body, in the order the body
// yields those solutions, duplicates kept, and the environment around it unchanged. A solution under which the
// head term is undefined contributes nothing, and a body with no solution gives the empty array, never undefined.

import { Env } from '../core/env.js';
import { evalLiteral, evaluate, match } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

// `[first | body]`: the `|` is already consumed and `open` is the `[` token, so the body is read up to the `]`
// that closes it. A comprehension's body holds at least one literal, as OPA's grammar has it.
function parseArrayCompr(p, first, open) {
  const body = p.parseBody(']');
  if (body.length === 0) p.fail('unexpected ] token');
  return { kind: 'ArrayCompr', text: p.text(open), term: first, body };
}

// The variables a declaration target or pattern declares: a variable itself, an array pattern's elements, an object
// pattern's values (never its keys), and a bare `input` or `data` read as a variable.
function declaredVars(term, out = []) {
  if (term === null || term === undefined) return out;
  if (term.kind === 'Var') out.push(term.name);
  else if (term.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var') out.push(term.head.name);
  else if (term.kind === 'ArrayTerm') for (const item of term.items) declaredVars(item, out);
  else if (term.kind === 'ObjectTerm') for (const [, value] of term.entries) declaredVars(value, out);
  return out;
}

// `env` without the bindings of `names`: a variable declared in the comprehension's body shadows a captured one of
// the same name from its declaration on, while what stands before the declaration still reads the captured value.
function without(env, names) {
  if (names.length === 0) return env;
  const drop = new Set(names);
  let out = Env.of(env.ctx);
  for (const name of env.names().filter((name) => !drop.has(name)).reverse()) out = out.bind(name, env.lookup(name));
  return out;
}

const isAssign = (literal) => literal.kind === 'Expr' && !literal.negated && literal.with.length === 0
  && literal.term.kind === 'Call' && literal.term.args.length === 2
  && (literal.term.target?.name === 'assign' || literal.term.infix === ':=');

// The [key, value] pairs a `some … in` or an `every` domain iterates, or null for a value that is no collection.
function domainPairs(domain) {
  if (isArray(domain)) return domain.map((value, i) => [num(BigInt(i)), value]);
  if (isObject(domain)) return domain.entries();
  if (isSet(domain)) return domain.values().map((value) => [value, value]);
  return null;
}

// The envs under which a `some key, value in domain` literal holds: the domain is read as captured, then its key
// and value patterns declare their variables, shadowing captured ones.
function* someInEnvs(literal, env) {
  const names = [...declaredVars(literal.key), ...declaredVars(literal.value)];
  for (const [domain, e] of evaluate(literal.domain, env)) {
    const pairs = domainPairs(domain);
    if (pairs === null) continue;
    for (const [key, value] of pairs) {
      const base = without(e, names);
      const keyed = literal.key === null ? [base] : match(literal.key, key, base);
      for (const e1 of keyed) yield* match(literal.value, value, e1);
    }
  }
}

// The envs under which an `every` literal holds: its domain is read as captured, and for every pair of the domain
// some binding of its key and value patterns, declared afresh, makes its body hold.
function* everyEnvs(literal, env) {
  const names = [...declaredVars(literal.key), ...declaredVars(literal.value)];
  for (const [domain, e] of evaluate(literal.domain, env)) {
    const pairs = domainPairs(domain);
    if (pairs === null) continue;
    const pairHolds = ([key, value]) => {
      const base = without(e, names);
      const keyed = literal.key === null ? [base] : match(literal.key, key, base);
      for (const e1 of keyed) {
        for (const e2 of match(literal.value, value, e1)) {
          for (const _held of bodyEnvs(literal.body, 0, e2)) return true;
        }
      }
      return false;
    };
    if (pairs.every(pairHolds)) yield e;
  }
}

// The envs one literal of a comprehension's body yields, its declarations shadowing captured variables. A negated
// literal holds exactly when the literal it negates has no solution, and binds nothing.
function* literalEnvs(literal, env) {
  if (literal.negated && literal.kind === 'Expr') {
    const inner = { ...literal, negated: false };
    for (const _solution of evalLiteral(inner, env)) return;
    yield env;
  } else if (isAssign(literal)) {
    const [target, source] = literal.term.args;
    for (const [value, e] of evaluate(source, env)) yield* match(target, value, without(e, declaredVars(target)));
  } else if (literal.kind === 'Some' && !literal.negated && literal.with.length === 0) {
    yield without(env, literal.vars.flatMap((v) => declaredVars(v)));
  } else if (literal.kind === 'SomeIn' && !literal.negated && literal.with.length === 0) {
    yield* someInEnvs(literal, env);
  } else if (literal.kind === 'Every' && !literal.negated && literal.with.length === 0) {
    yield* everyEnvs(literal, env);
  } else {
    yield* evalLiteral(literal, env);
  }
}

// The envs under which `body` holds from its `from`-th literal on, left to right.
function* bodyEnvs(body, from, env) {
  if (from === body.length) {
    yield env;
    return;
  }
  for (const e of literalEnvs(body[from], env)) yield* bodyEnvs(body, from + 1, e);
}

function* evalArrayCompr(node, env) {
  const values = [];
  for (const inner of bodyEnvs(node.body, 0, env)) {
    for (const [value] of evaluate(node.term, inner)) values.push(value);
  }
  yield [arrayOf(values), env];
}

defineSyntax('comprehension', 'array', parseArrayCompr);
defineNode('ArrayCompr', evalArrayCompr);
