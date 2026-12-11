// L023-in: Membership: `x in xs` and `k, v in xs` over arrays, objects, sets and other values (DESIGN.md
// "Leaves", "The parser", "Evaluation" and "Builtins"). OPA v1.23.0's `in` (ast/builtins.go internal.member_2
// and internal.member_3, topdown's membership): `x in xs` reads the collection's values — an object's values,
// never its keys — and `k, v in xs` its [key, value] pairs — an array's indices, a set's element as its own key.
// An array's index is read from the number's text: 1 and 1.0 name an index, 1e0 names none, whatever their equal
// value; an object or a set key is read by value, so 1e0 names its pair there.
// Anything else is no collection and the expression is false, never an error; an argument that takes no value
// makes the whole expression undefined. A pattern still open is matched against each pair, so it binds; a pattern
// already ground is checked once against them all, so `1 in [1, 1]` holds once, not once per element. As a term
// the call takes the boolean value: false where it is defined and nothing matches.
//
// The form this leaf picks (DESIGN.md "Builtins": a leaf picks its form) is the Call intercept, as L012-assign
// and L013-unify do for theirs, not a special: a special's envs carry no false, so a bare `1 in [2]` would
// answer `[]` where OPA answers a row of value false, and a special skips the compiler's arity checks, so a
// four-argument call would answer where OPA reports `internal.member_2: arity mismatch`. Answered as a term, the
// call keeps its boolean everywhere — a literal holds on true, `x := 1 in [2]` binds false, a bare query
// captures false — and the arity checks still apply.
//
// L005-eval answers these two names inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap
// until this leaf lands, and that stopgap answers `k, v in xs` over objects as false. This module retires the
// two names from SIMPLE_BUILTINS, so the evaluator's builtin-table path no longer answers them and the intercept
// below does, which is the form DESIGN.md "Builtins" gives a builtin that binds variables.

import { evaluate, intercept, match } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineSyntax } from '../core/registry.js';
import { INFIX } from '../core/syntax.js';
import { equal, isArray, isNumber, isObject, isSet } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

const MEMBER_2 = 'internal.member_2';
const MEMBER_3 = 'internal.member_3';

SIMPLE_BUILTINS.delete(MEMBER_2);
SIMPLE_BUILTINS.delete(MEMBER_3);

// The [key, value] pairs of `domain` in OPA's iteration order: an array's indices, an object's entries, a
// set's elements as their own keys; null when it is no collection.
function pairsOf(domain) {
  if (isArray(domain)) return domain.map((value, index) => [num(BigInt(index)), value]);
  if (isObject(domain)) return domain.entries();
  if (isSet(domain)) return domain.values().map((value) => [value, value]);
  return null;
}

// The variables a pattern term still leaves open under `env`: a variable unbound, or one inside an array or
// an object's value (an object's keys are never such a place).
function openVars(term, env) {
  const found = new Set();
  const stack = [term];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node.kind === 'Var') {
      if (!env.isBound(node.name)) found.add(node.name);
    } else if (node.kind === 'ArrayTerm') {
      for (let i = node.items.length - 1; i >= 0; i -= 1) stack.push(node.items[i]);
    } else if (node.kind === 'ObjectTerm') {
      for (let i = node.entries.length - 1; i >= 0; i -= 1) stack.push(node.entries[i][1]);
    }
  }
  return found;
}

// Whether the pattern `term` takes a value under `env`: a variable is a placeholder for the match, a scalar
// always has one, a composite when every part has one, anything else when it evaluates to a value.
function patternDefined(term, env) {
  if (term.kind === 'Var' || term.kind === 'Scalar') return true;
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    return term.items.every((item) => patternDefined(item, env));
  }
  if (term.kind === 'ObjectTerm') {
    return term.entries.every(([key, value]) => patternDefined(key, env) && patternDefined(value, env));
  }
  const it = evaluate(term, env)[Symbol.iterator]();
  const step = it.next();
  it.return?.();
  return !step.done;
}

// The envs under which `term` is one of the `pairs`' values: matched against each pair while it is still
// open, checked once against them all once it is ground, so a ground value that matches twice holds once.
function* matchValue(term, pairs, env) {
  if (openVars(term, env).size > 0) {
    for (const [, value] of pairs) yield* match(term, value, env);
  } else {
    for (const [value, e] of evaluate(term, env)) {
      if (pairs.some(([, v]) => equal(v, value))) yield e;
    }
  }
}

// The index a number key names into an array, or null: OPA reads the key's text, so 1 and 1.0 name an index
// and 1e0 names none, whatever their equal value — a variable holding 1e0, and 1e0 read from input, name none
// either, while 1e0 + 0 names one, its text being 1. An object or a set key is read by value instead, so 1e0
// names its pair there.
function arrayIndex(key) {
  const m = /^(-?)([0-9]+)(?:\.([0-9]+))?$/.exec(key.text);
  if (m === null || (m[3] !== undefined && !/^0*$/.test(m[3]))) return null;
  const digits = m[2].replace(/^0+/, '');
  return BigInt(`${m[1]}${digits === '' ? '0' : digits}`);
}

// The envs under which `keyTerm` is one of the `pairs`' keys and `valueTerm` the value it pairs with: the key
// is matched or checked first, then the value against the pairs that key leaves. Into an array a ground number
// key names its index by text (arrayIndex above); into anything else a ground key is checked by value.
function* matchKeyValue(keyTerm, valueTerm, pairs, env, array = false) {
  if (openVars(keyTerm, env).size > 0) {
    for (const [key, value] of pairs) {
      for (const e1 of match(keyTerm, key, env)) yield* matchValue(valueTerm, [[key, value]], e1);
    }
  } else {
    for (const [key, e1] of evaluate(keyTerm, env)) {
      let matching = pairs.filter(([k]) => equal(k, key));
      if (array && isNumber(key)) {
        const index = arrayIndex(key);
        matching = index === null || index < 0n || index >= BigInt(pairs.length) ? [] : [pairs[Number(index)]];
      }
      yield* matchValue(valueTerm, matching, e1);
    }
  }
}

// The [boolean, env] pairs of the member call: one per value its domain takes, true where a pair matches and
// false where the call is defined and none does. A call with one argument more than the catalogue's arity
// carries its boolean as an output argument instead.
function* memberValues(call, env) {
  const name = call.target?.name;
  if (name !== MEMBER_2 && name !== MEMBER_3) return;
  const arity = name === MEMBER_2 ? 2 : 3;
  if (call.args.length !== arity && call.args.length !== arity + 1) return;
  const inputs = call.args.slice(0, arity);
  const domainTerm = inputs[arity - 1];
  for (const [domain, e1] of evaluate(domainTerm, env)) {
    const pairs = pairsOf(domain);
    let matched = false;
    if (pairs !== null) {
      const found = arity === 2
        ? matchValue(inputs[0], pairs, e1)
        : matchKeyValue(inputs[0], inputs[1], pairs, e1, isArray(domain));
      for (const e2 of found) {
        matched = true;
        yield [true, e2];
      }
    }
    if (!matched && inputs.slice(0, arity - 1).every((term) => patternDefined(term, e1))) {
      yield [false, e1];
    }
  }
}

// The call's output argument, or null: one argument more than the catalogue's arity.
function outputOf(call) {
  const arity = call.target.name === MEMBER_2 ? 2 : 3;
  return call.args.length > arity ? call.args[arity] : null;
}

// A member call as a term takes its boolean value: true for each env it holds under, false once where it is
// defined and nothing matches, nothing where it is undefined. With an output argument the call itself yields
// true, and the boolean is matched against the output argument instead.
function* memberCallValue(call, env) {
  const output = outputOf(call);
  for (const [value, e] of memberValues(call, env)) {
    if (output === null) yield [value, e];
    else for (const e2 of match(output, value, e)) yield [true, e2];
  }
}

const isMemberCall = (call) => call.kind === 'Call' && call.target?.kind === 'builtin'
  && (call.target.name === MEMBER_2 || call.target.name === MEMBER_3);

// A member call as a term is the core's Call evaluator's business, which only yields a value from the builtin
// table and a special would only yield true, so this leaf takes it over (as L012-assign and L013-unify do for
// theirs) and yields the boolean itself.
intercept('node', 'Call', (call, env, next) => (isMemberCall(call) ? memberCallValue(call, env) : next()));

// The `infix` table's `in` entry: `x in xs` is internal.member_2, `k, v in xs` internal.member_3. `token` is
// the `in` token the core consumed, or the comma tryCommaIn handed over after a term that is not inside a list;
// then the second term is read and `in` must follow, or null answers and the core backs out. A member call is
// itself a term, so a further `in` chains on the left, as OPA's parser nests it: `1, 2 in [2] in [false, true]`
// is `(1, 2 in [2]) in [false, true]`, and `1 in [2], 3 in [4]` is no member call at all, a parse error.
function parseIn(p, left, token) {
  const power = INFIX.in.power + 1;
  const ref = (name) => ({ kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] });
  const call = (name, args, text) => ({ kind: 'Call', text, fn: ref(name), args, target: null, infix: 'in' });
  let result;
  let text = left.text;
  if (token.value === ',') {
    const second = p.parseTerm(power);
    if (!p.at('in')) return null;
    p.next();
    const domain = p.parseTerm(power);
    text = `${text}, ${second.text} in ${domain.text}`;
    result = call(MEMBER_3, [left, second, domain], text);
  } else {
    const domain = p.parseTerm(power);
    text = `${text} in ${domain.text}`;
    result = call(MEMBER_2, [left, domain], text);
  }
  while (p.at('in')) {
    p.next();
    const domain = p.parseTerm(power);
    text = `${text} in ${domain.text}`;
    result = call(MEMBER_2, [result, domain], text);
  }
  return result;
}

defineSyntax('infix', 'in', parseIn);
