// L022-some: `some x, y`: declared locals and their scope. Its row is in DESIGN.md "Leaves".
//
// A `some` declaration introduces locals whose scope is the rest of the body; the
// literal itself always holds and binds nothing. Renaming the declared locals apart,
// and the declaration errors (declared twice, redeclaring an argument, unused), are
// the locals and declarations stages' (L012-assign, L032-declarations), which already
// read `Some` nodes. When `in` follows the first term, or the second, the literal is
// membership iteration instead and is handed to the `some in` entry (L024-some-in),
// whose key and value are patterns, not only variables.
//
// A declared local is often bound by the ref that mentions it, as in
// `some foo; foo == input.foos[foo]`: OPA's planner iterates the ref, binding `foo`
// to each key, and only then compares. The comparison evaluator reads its arguments
// left to right, so an unbound variable on the left would leave the call undefined
// before the ref on the right can bind it. The intercept below answers a comparison
// call that came out undefined by evaluating its arguments right to left first,
// which is the order that lets a ref bind the variable it mentions.

import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { compare } from '../core/value.js';

// Terms bind tighter than `in`: the landed parseTerm(min) keeps operators of power >= min.
const POWER = 11;

function declaredVar(p, term) {
  if (term.kind !== 'Var') p.fail('expected variable');
  return term;
}

function parseSome(p, token) {
  const someIn = syntaxOf('literal', 'some in');
  const first = p.parseTerm(POWER);
  if (p.at('in') && someIn !== undefined) return someIn(p, token, [first]);
  if (!p.accept(',')) {
    return { kind: 'Some', text: p.text(token), vars: [declaredVar(p, first)], negated: false, with: [] };
  }
  const second = p.parseTerm(POWER);
  if (p.at('in') && someIn !== undefined) return someIn(p, token, [first, second]);
  const vars = [declaredVar(p, first), declaredVar(p, second)];
  while (p.accept(',')) vars.push(declaredVar(p, p.parseTerm(POWER)));
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

/** The envs under which a `some` declaration holds: `env` itself, once. */
function* evalSome(_literal, env) {
  yield env;
}

const COMPARE_NAMES = ['equal', 'neq', 'gt', 'gte', 'lt', 'lte'];

const isCompare = (call) => call.target?.kind === 'builtin'
  && COMPARE_NAMES.includes(call.target.name) && call.args.length === 2;

// Whether the comparison `name` holds for a compare() result `c`: its sign picks
// which of the six names hold (zero: equal and the inclusive pair; below: neq and
// the less-than pair; above: neq and the greater-than pair).
function compareHolds(name, c) {
  if (c === 0) return name === 'equal' || name === 'gte' || name === 'lte';
  return name === 'neq' || name === (c < 0 ? 'lt' : 'gt') || name === (c < 0 ? 'lte' : 'gte');
}

// The [value, env] pairs of a comparison whose arguments are evaluated right to
// left, so a ref on the right binds a variable the left only mentions.
function* compareReversed(call, env) {
  for (const [right, e1] of evaluate(call.args[1], env)) {
    for (const [left, e2] of evaluate(call.args[0], e1)) {
      yield [compareHolds(call.target.name, compare(left, right)), e2];
    }
  }
}

function* evalCompare(call, env, next) {
  let any = false;
  for (const pair of next()) {
    any = true;
    yield pair;
  }
  if (!any) yield* compareReversed(call, env);
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));
intercept('node', 'Call', (call, env, next) => (isCompare(call) ? evalCompare(call, env, next) : next()));
