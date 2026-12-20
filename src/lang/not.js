// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds, once
// and binding nothing of its own, exactly when the expression has no solution under the bindings
// around it: a false value, an undefined ref and a failed unification all make it hold, any
// solution makes it fail. What OPA's compiler takes out of a negated expression before the
// negation runs (core/negation-lift.js: nested calls, the refs in composites, a call's ref
// arguments, the segments of a ref that is a side of `=`) is evaluated first, outside, once per
// value it takes, and the variables of its refs stay bound in the body around the negation; an
// undefined part taken out leaves the literal undefined instead of holding (`not input.missing
// == 1` in a query), while a ref left in place is undefined inside the negation, which then
// holds (`not input.missing = 1`; in a module `==` is read as `=` first, so there it holds too).
// In a module that imports the keyword (`future.keywords.not`, all of `future.keywords`,
// `rego.v2`) OPA evaluates all of it inside the negation instead. The core's intercept
// (core/negation.js, brought in by L025-every, whose bodies hold negations) answers negated
// literals in front of the evaluation core; the evaluator registered here is the same reading,
// for the `Not` node entry itself, and its landing is what tells the `with` leaves to hand a
// negated literal back to evalLiteral under their replacements.
//
// A variable read only inside the negation is the safety stage's `var x is unsafe`
// (rego_unsafe_var_error, L031-safety): the body is reordered so a variable another literal
// binds is bound before the negation reads it, and nothing the negated expression binds escapes
// it. `:=` inside is the locals stage's `cannot assign vars inside negated expression` (L012).
//
// Parsing: the parser core hands this leaf the consumed `not` token. `not[` with no space is a
// ref over a variable named `not`, as `not.x` is (OPA's isNegated), so the token is given back
// as a name. `not some` and `not every` are OPA's parse errors. A standalone `not { … }` or
// `not (…)` is handed to the `logic` table's `not` entry (L037-logic-ops), which reads it as
// an explicit body or a group where the module enables that, and as a negated set, object or
// parenthesised term where it does not. Anything else is one plain expression literal, a term
// (a comma membership included) with an optional `=` or `:=`, marked negated; a `with` after
// it is the parser core's, onto the whole literal.

import { evalLiteral, evaluate } from '../core/eval.js';
import { lifted } from '../core/negation-lift.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// One plain expression literal at the parser's position, as the parser core reads one.
function parsePlain(p, start) {
  const left = tryCommaIn(p, p.parseTerm(0));
  const op = p.at('=') || p.at(':=') ? p.next() : null;
  const term = op === null ? left : {
    kind: 'Call',
    text: p.text(start),
    fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
    args: [left, p.parseTerm(0)],
    target: null,
    infix: op.value,
  };
  return { kind: 'Expr', text: p.text(start), term, negated: false, with: [] };
}

/** The `not` entry of the literal table; `token` is the consumed `not`. */
function parseNot(p, token) {
  const next = p.peek();
  if (next.value === '[' && next.start === token.end) {
    // `not[0]` is a ref over the variable `not`, not a negation.
    token.type = 'ident';
    p.pos -= 1;
    return p.parseLiteral();
  }
  if (next.value === 'some' || next.value === 'every') {
    p.fail(`illegal negation of '${next.value}'`);
  }
  if (next.value === '{' || next.value === '(') {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  const inner = parsePlain(p, token);
  return { ...inner, negated: true, text: p.text(token) };
}

defineSyntax('literal', 'not', parseNot);

// The negated expression of a literal as OPA evaluates it, kept by its term: the expression with
// what is taken out of it replaced by variables, and the taken-out terms in the order they run.
// `inQuery` and `liftedInside` are marked on the literal after the compile stages
// (core/negation.js): a query keeps `==` a call, a module importing the keyword lifts inside.
const rewritten = new WeakMap();

function liftedOf(literal) {
  if (!rewritten.has(literal.term)) {
    rewritten.set(literal.term, lifted(literal.term, literal.inQuery === true));
  }
  return rewritten.get(literal.term);
}

// Whether `literal` has a solution under `env`, reading no further than the first one.
function hasSolution(literal, env) {
  const solutions = evalLiteral(literal, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  return found;
}

/**
 * The envs under which the negated literal holds. The taken-out terms run first, outside, in
 * order, depth-first: for each way they evaluate, the literal holds when the rest of the
 * expression then has no solution, yielding the env around it with whatever the taken-out
 * terms' refs bound there (the names given to the terms themselves stay inside). Where the
 * module imports the keyword all of it is inside instead, so one solution anywhere fails it
 * and it yields `env` once. A negated literal of another kind (a group or explicit body of
 * L037) holds when that literal has no solution.
 */
function* evalNot(literal, env) {
  if (literal.kind !== 'Expr') {
    if (!hasSolution({ ...literal, negated: false }, env)) yield env;
    return;
  }
  const { term, lifts } = liftedOf(literal);
  const positive = { ...literal, term, negated: false };
  const inside = literal.liftedInside === true;
  function* run(index, current) {
    if (index < lifts.length) {
      const { name, term: taken } = lifts[index];
      for (const [value, bound] of evaluate(taken, current)) {
        yield* run(index + 1, bound.bind(name, value));
      }
      return;
    }
    if (hasSolution(positive, current)) return;
    let out = env;
    for (const name of current.names()) {
      if (!name.startsWith('$not') && out.lookup(name) === undefined) {
        out = out.bind(name, current.lookup(name));
      }
    }
    yield out;
  }
  if (!inside) {
    yield* run(0, env);
    return;
  }
  // Inside, a single solution under any evaluation of the taken-out terms fails the literal.
  const solves = (index, current) => (index === lifts.length
    ? hasSolution(positive, current)
    : [...evaluate(lifts[index].term, current)]
      .some(([value, bound]) => solves(index + 1, bound.bind(lifts[index].name, value))));
  if (!solves(0, env)) yield env;
}

defineNode('Not', evalNot);
