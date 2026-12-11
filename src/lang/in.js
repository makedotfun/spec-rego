// L023-in: Membership: `x in xs` and `k, v in xs` over arrays, objects, sets and other values. Its row is in
// DESIGN.md "Leaves".
//
// OPA's membership (topdown/builtins.go builtinMember and its three-argument twin): `x in xs` is true once
// per element of xs equal to x, binding x when it is unbound, and false when no element matches; `k, v in
// xs` is true once per entry, binding k to the entry's key (an array's index, a set's element itself, an
// object's key) and v to its value. Over any other value membership is false; over an undefined collection
// it is undefined. The calls bind variables, so they take the node evaluation of Call over (core/eval.js
// intercept) and match against the call's terms (core/eval.js match), yielding the boolean each match
// makes. L005-eval answers both names inside the evaluator as a stopgap (eval/eval/builtins.js
// SIMPLE_BUILTINS) without binding or a false answer; the intercept alone would never be reached in a
// literal, so this module also retires the two names from SIMPLE_BUILTINS.
//
// The parse of `k, v in xs` is this leaf's too (parser/expr.js tryCommaIn): after the comma, a term, the
// keyword `in`, and the collection term; anything else is no membership and the caller rewinds.

import { evaluate, intercept, match } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineSyntax } from '../core/registry.js';
import { INFIX } from '../core/syntax.js';
import { isArray, isObject, isSet } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { makeBuiltinRef } from '../parser/expr.js';

SIMPLE_BUILTINS.delete('internal.member_2');
SIMPLE_BUILTINS.delete('internal.member_3');

// The infix table calls this with the `in` token itself consumed (the two-argument form); tryCommaIn calls
// it with the comma consumed (the three-argument form, or null when no `in` follows).
function parseIn(p, left, tok) {
  if (tok.value === 'in') {
    const right = p.parseTerm(INFIX.in.power + 1);
    return {
      kind: 'Call',
      text: p.text(tok),
      fn: makeBuiltinRef('internal.member_2'),
      args: [left, right],
      target: null,
      infix: 'in',
    };
  }
  const second = p.parseTerm(INFIX.in.power + 1);
  if (!p.at('in')) return null;
  p.next();
  const right = p.parseTerm(INFIX.in.power + 1);
  let term = {
    kind: 'Call',
    text: p.text(tok),
    fn: makeBuiltinRef('internal.member_3'),
    args: [left, second, right],
    target: null,
    infix: 'in',
  };
  // `in` chains left-associatively: `k, v in xs in ys` is `(k, v in xs) in ys`.
  while (p.at('in')) {
    const inTok = p.next();
    term = {
      kind: 'Call',
      text: p.text(inTok),
      fn: makeBuiltinRef('internal.member_2'),
      args: [term, p.parseTerm(INFIX.in.power + 1)],
      target: null,
      infix: 'in',
    };
  }
  return term;
}

function* entriesOf(xs) {
  if (isArray(xs)) {
    for (let i = 0; i < xs.length; i++) yield [num(BigInt(i)), xs[i]];
  } else if (isSet(xs)) {
    for (const v of xs.values()) yield [v, v];
  } else if (isObject(xs)) {
    yield* xs.entries();
  }
}

function* member2(node, env) {
  const [xTerm, xsTerm] = node.args;
  for (const [xs, e1] of evaluate(xsTerm, env)) {
    let any = false;
    for (const [, v] of entriesOf(xs)) {
      for (const e of match(xTerm, v, e1)) {
        any = true;
        yield [true, e];
      }
    }
    if (!any) yield [false, e1];
  }
}

function* member3(node, env) {
  const [kTerm, vTerm, xsTerm] = node.args;
  for (const [xs, e1] of evaluate(xsTerm, env)) {
    let any = false;
    for (const [k, v] of entriesOf(xs)) {
      for (const e2 of match(kTerm, k, e1)) {
        for (const e of match(vTerm, v, e2)) {
          any = true;
          yield [true, e];
        }
      }
    }
    if (!any) yield [false, e1];
  }
}

function evalMemberCall(node, env, next) {
  if (node.target?.kind !== 'builtin') return next();
  if (node.target.name === 'internal.member_2') return member2(node, env);
  if (node.target.name === 'internal.member_3') return member3(node, env);
  return next();
}

defineSyntax('infix', 'in', parseIn);
intercept('node', 'Call', evalMemberCall);
