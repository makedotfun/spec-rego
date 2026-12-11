// The evaluator's calling convention (DESIGN.md "Evaluation"), the one place it lives:
//
//   evaluate(term, env)          the values `term` takes under `env`: an iterable of [value, env] pairs, produced
//                                lazily, each env binding whatever unbound variables the term bound to give it (a ref
//                                with an unbound variable, `data.users[i]`, yields once per key). Undefined is no pair.
//   match(term, value, env)      the envs under which `term` equals the known `value`: a variable binds, a pattern
//                                destructures, anything else is evaluated and compared
//   evalLiteral(literal, env)    the envs under which a body literal holds (each `with` and `not` applied first)
//   evalBody(body, env)          the envs under which every literal holds, left to right (a conjunction)
//
// A term's or a literal's evaluator is the registry's `node` entry for its kind; an evaluator is normally a generator,
// and a consumer may stop early, so never rely on running to the end. An error OPA reports is a thrown RegoError.
// Collection terms are evaluated here, in the core, as the values they build are core values.

import { InternalError } from './errors.js';
import { divide, multiply, add, subtract, remainder } from '../builtins/arith.js';
import { num } from './number.js';
import { matchOf, nodeOf } from './registry.js';
import { arrayOf, compare, equal, holds, isArray, isObject, isSet, objectOf, setOf } from './value.js';

function evaluatorOf(kind) {
  const run = nodeOf(kind);
  if (run === undefined) throw new InternalError(`no evaluator for ${kind}`);
  return run;
}

function* evalItems(items, env, index, acc) {
  if (index === items.length) {
    yield [acc, env];
    return;
  }
  for (const [val, e] of evaluate(items[index], env)) {
    yield* evalItems(items, e, index + 1, [...acc, val]);
  }
}

function* evalEntries(entries, env, index, acc) {
  if (index === entries.length) {
    yield [acc, env];
    return;
  }
  const [keyTerm, valTerm] = entries[index];
  for (const [k, e1] of evaluate(keyTerm, env)) {
    for (const [v, e2] of evaluate(valTerm, e1)) {
      yield* evalEntries(entries, e2, index + 1, [...acc, [k, v]]);
    }
  }
}

function* evalCollection(term, env) {
  if (term.kind === 'ObjectTerm') {
    for (const [pairs, e] of evalEntries(term.entries, env, 0, [])) yield [objectOf(pairs), e];
  } else if (term.kind === 'SetTerm') {
    for (const [vals, e] of evalItems(term.items, env, 0, [])) {
      yield [setOf(vals), e];
    }
  } else {
    for (const [vals, e] of evalItems(term.items, env, 0, [])) yield [arrayOf(vals), e];
  }
}

const COLLECTIONS = new Set(['ArrayTerm', 'ObjectTerm', 'SetTerm']);


// L015-compare (shared core): `lt`, `lte`, `gt`, `gte` over OPA's total order. The head's simple
// builtin path leaves these undefined for composite operands; OPA v1.23.0 orders every pair of
// values, so the comparison calls are answered here, where every evaluation funnels through.
const ORDER_TEST = { lt: (c) => c < 0, lte: (c) => c <= 0, gt: (c) => c > 0, gte: (c) => c >= 0 };

function isCompareOrderCall(term) {
  return term.kind === 'Call' && term.target?.kind === 'builtin' && ORDER_TEST[term.target.name] !== undefined;
}

function* evalCompareOrderArgs(terms, env, index = 0, acc = []) {
  if (index === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [val, e] of evaluate(terms[index], env)) {
    yield* evalCompareOrderArgs(terms, e, index + 1, [...acc, val]);
  }
}

function* evaluateCompareOrder(node, env) {
  const arity = 2;
  const hasOut = node.args.length === arity + 1;
  if (node.args.length !== arity && !hasOut) return;
  const inputTerms = hasOut ? node.args.slice(0, arity) : node.args;
  const outputTerm = hasOut ? node.args[arity] : null;
  for (const [vals, e] of evalCompareOrderArgs(inputTerms, env)) {
    const value = ORDER_TEST[node.target.name](compare(vals[0], vals[1]));
    if (outputTerm === null) {
      yield [value, e];
      continue;
    }
    for (const e2 of match(outputTerm, value, e)) yield [true, e2];
  }
}


/** The envs under which a bare ordered-comparison expression holds (L015-compare). */
function* evalCompareOrderExpr(node, env) {
  for (const [value, e] of evaluateCompareOrder(node, env)) if (holds(value)) yield e;
}

/** The envs under which a bare arithmetic expression holds (L038-arith). */
function* evalArithExpr(node, env) {
  for (const [value, e] of evaluateArith(node, env)) if (holds(value)) yield e;
}


// L038-arith (shared core): `plus`, `minus`, `mul`, `div`, `rem` — exact arbitrary-precision
// arithmetic and set difference live in src/builtins/arith.js; the calls are answered here, where
// every evaluation funnels through, so the leaf's type errors and the strict-builtin-errors
// switch apply the way OPA v1.23.0 applies them.
const ARITH = new Map([
  ['plus', { fn: add, arity: 2 }],
  ['minus', { fn: subtract, arity: 2 }],
  ['mul', { fn: multiply, arity: 2 }],
  ['div', { fn: divide, arity: 2 }],
  ['rem', { fn: remainder, arity: 2 }],
]);

function isArithCall(term) {
  return term.kind === 'Call' && term.target?.kind === 'builtin' && ARITH.has(term.target.name);
}

function* evalArithArgs(terms, env, index = 0, acc = []) {
  if (index === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [val, e] of evaluate(terms[index], env)) {
    yield* evalArithArgs(terms, e, index + 1, [...acc, val]);
  }
}

function* evaluateArith(node, env) {
  const { fn, arity } = ARITH.get(node.target.name);
  const hasOut = node.args.length === arity + 1;
  if (node.args.length !== arity && !hasOut) return;
  const inputTerms = hasOut ? node.args.slice(0, arity) : node.args;
  const outputTerm = hasOut ? node.args[arity] : null;
  for (const [vals, e] of evalArithArgs(inputTerms, env)) {
    let value;
    try {
      value = fn(vals[0], vals[1]);
    } catch (err) {
      // A rego_type_error aborts the query; a builtin error stops only under --strict-builtin-errors.
      if (err?.code === 'rego_type_error' || e.ctx.strict) throw err;
      continue;
    }
    if (outputTerm === null) {
      yield [value, e];
      continue;
    }
    for (const e2 of match(outputTerm, value, e)) yield [true, e2];
  }
}

// L013-unify (shared core): unification `=` and composite destructuring `:=`. The head's own
// paths skip object patterns against refs and calls, bind nothing for a pair of unbound
// variables, and make a single pass over array pairs; OPA v1.23.0 unifies pairwise to a
// fixpoint, so `[x, y] = [y, 1]` binds both. The intercepts below answer `eq` calls and
// composite `assign` calls the way OPA does; every other form keeps the head's behaviour.

function isUnboundVarTerm(term, env) {
  return term.kind === 'Var' && env.lookup(term.name) === undefined;
}

function isPatternTerm(term) {
  return term.kind === 'ArrayTerm' || term.kind === 'ObjectTerm';
}

function isDeferredTerm(term) {
  return term.kind === 'Ref' || term.kind === 'Call';
}

function* unifyPair(a, b, env) {
  if (isUnboundVarTerm(a, env) && isUnboundVarTerm(b, env)) {
    yield env;
    return;
  }
  if (isUnboundVarTerm(a, env)) {
    for (const [val, e] of evaluate(b, env)) yield e.bind(a.name, val);
    return;
  }
  if (isUnboundVarTerm(b, env)) {
    for (const [val, e] of evaluate(a, env)) yield e.bind(b.name, val);
    return;
  }
  if (a.kind === 'ArrayTerm' && b.kind === 'ArrayTerm') {
    yield* unifyArrayPairs(a.items, b.items, env);
    return;
  }
  if (a.kind === 'ObjectTerm' || b.kind === 'ObjectTerm') {
    const [pattern, other] = a.kind === 'ObjectTerm' ? [a, b] : [b, a];
    for (const [val, e] of evaluate(other, env)) yield* match(pattern, val, e);
    return;
  }
  let yielded = false;
  for (const [val, e] of evaluate(a, env)) {
    for (const e2 of match(b, val, e)) {
      yielded = true;
      yield e2;
    }
  }
  if (!yielded) {
    for (const [val, e] of evaluate(b, env)) yield* match(a, val, e);
  }
}

/** Pairwise unification to a fixpoint: a pass that binds a variable reopens the earlier pairs.
 *  A pair of two unbound variables waits for a later pair to bind one; a pair that no pass ever
 *  resolves fails the whole unification, as an unbound pair does in OPA. */
function* unifyArrayPairs(as, bs, env) {
  if (as.length !== bs.length) return;
  let envs = [{ env, open: as.map((_, i) => i) }];
  let progress = true;
  while (progress && envs.length > 0) {
    progress = false;
    const next = [];
    for (const state of envs) {
      const open = [];
      let e = state.env;
      for (const i of state.open) {
        if (isUnboundVarTerm(as[i], e) && isUnboundVarTerm(bs[i], e)) {
          open.push(i);
          continue;
        }
        const before = e;
        const steps = [...unifyPair(as[i], bs[i], e)];
        if (steps.length === 0) {
          e = null;
          break;
        }
        e = steps[0];
        if (e !== before) progress = true;
      }
      if (e === null) continue;
      next.push({ env: e, open });
    }
    envs = next;
  }
  for (const state of envs) if (state.open.length === 0) yield state.env;
}

function* evaluateUnify(node, env) {
  for (const e of unifyPair(node.args[0], node.args[1], env)) yield [true, e];
}

function* evaluateUnifyAssign(node, env) {
  const [lhs, rhs] = node.args;
  if (!isPatternTerm(lhs)) return;
  for (const [val, e] of evaluate(rhs, env)) {
    for (const e2 of match(lhs, val, e)) yield e2;
  }
}

function isUnifyCall(term, name) {
  return term.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === name;
}

/** The [value, env] pairs of `term` under `env`. */
export function evaluate(term, env) {
  if (COLLECTIONS.has(term.kind)) return evalCollection(term, env);
  if (isArithCall(term)) return evaluateArith(term, env);
  if (isCompareOrderCall(term)) return evaluateCompareOrder(term, env);
  if (isUnifyCall(term, 'eq')) return evaluateUnify(term, env);
  if (isUnifyCall(term, 'assign')) {
    return (function* () { for (const e of evaluateUnifyAssign(term, env)) yield [true, e]; })();
  }
  return evaluatorOf(term.kind)(term, env);
}

function* matchItems(items, values, env, index) {
  if (index === items.length) {
    yield env;
    return;
  }
  for (const e of match(items[index], values[index], env)) {
    yield* matchItems(items, values, e, index + 1);
  }
}

function* matchObject(term, value, env, index) {
  if (index === term.entries.length) {
    yield env;
    return;
  }
  const [keyTerm, valTerm] = term.entries[index];
  for (const [k, e1] of evaluate(keyTerm, env)) {
    const v = value.get(k);
    if (v === undefined) continue;
    for (const e2 of match(valTerm, v, e1)) yield* matchObject(term, value, e2, index + 1);
  }
}

/** The envs under which `term` equals `value`. */
export function* match(term, value, env) {
  if (term.kind === 'ArrayTerm') {
    if (isArray(value) && value.length === term.items.length) {
      yield* matchItems(term.items, value, env, 0);
    }
    return;
  }
  if (term.kind === 'ObjectTerm') {
    if (isObject(value) && value.size === term.entries.length) {
      yield* matchObject(term, value, env, 0);
    }
    return;
  }
  const m = matchOf(term.kind);
  if (m !== undefined) {
    yield* m(term, value, env);
    return;
  }
  for (const [v, e] of evaluate(term, env)) if (equal(v, value)) yield e;
}

function domainPairs(domain) {
  if (isArray(domain)) return domain.map((v, i) => [num(BigInt(i)), v]);
  if (isObject(domain)) return domain.entries();
  if (isSet(domain)) return domain.values().map((v) => [v, v]);
  return null;
}

function* evalSomeIn(literal, env) {
  for (const [domain, e] of evaluate(literal.domain, env)) {
    const pairs = domainPairs(domain);
    if (pairs === null) continue;
    if (literal.key && isObject(domain)) continue;
    for (const [k, v] of pairs) {
      const keyEnvs = literal.key ? match(literal.key, k, e) : [e];
      for (const e1 of keyEnvs) yield* match(literal.value, v, e1);
    }
  }
}

function* evalEvery(literal, env) {
  for (const [domain, e] of evaluate(literal.domain, env)) {
    const pairs = domainPairs(domain);
    if (pairs === null) continue;
    if (literal.key && isObject(domain)) continue;
    let holds = true;
    for (const [k, v] of pairs) {
      let pairHolds = false;
      const keyEnvs = literal.key ? match(literal.key, k, e) : [e];
      for (const e1 of keyEnvs) {
        for (const e2 of match(literal.value, v, e1)) {
          const it = evalBody(literal.body, e2)[Symbol.iterator]();
          if (!it.next().done) pairHolds = true;
          it.return?.();
          if (pairHolds) break;
        }
        if (pairHolds) break;
      }
      if (!pairHolds) {
        holds = false;
        break;
      }
    }
    if (holds) yield e;
  }
}

function* evalNot(literal, env) {
  if (literal.kind === 'Expr' && literal.term?.kind === 'Call'
    && literal.term.target?.kind === 'function') return;
  const inner = { ...literal, negated: false };
  const it = evalLiteral(inner, env)[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

function setAtPath(doc, path, value) {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  const pairs = isObject(doc) ? doc.entries().filter(([k]) => !equal(k, head)) : [];
  const child = isObject(doc) ? doc.get(head) : undefined;
  pairs.push([head, setAtPath(child, rest, value)]);
  return objectOf(pairs);
}

function* evalWith(literal, env) {
  const mods = literal.with.slice(0, 1);
  function* apply(index, ctx, e) {
    if (index === mods.length) {
      const inner = { ...literal, with: [] };
      for (const e2 of evalLiteral(inner, e.withContext(ctx))) yield e2.withContext(env.ctx);
      return;
    }
    const { target, value } = mods[index];
    for (const [v, e2] of evaluate(value, e)) {
      const path = target.path.map((s) => (s.kind === 'Scalar' ? s.value : undefined));
      if (path.includes(undefined)) continue;
      let next;
      if (target.head.name === 'input') next = ctx.derive({ input: setAtPath(ctx.input, path, v) });
      else if (target.head.name === 'data') next = ctx.derive({ data: setAtPath(ctx.data, path, v) });
      else continue;
      yield* apply(index + 1, next, e2);
    }
  }
  yield* apply(0, env.ctx, env);
}

/** The envs under which the body literal `literal` holds. */
export function evalLiteral(literal, env) {
  if (literal.with.length > 0) return evalWith(literal, env);
  if (literal.negated) return evalNot(literal, env);
  if (literal.kind === 'Expr' && isCompareOrderCall(literal.term)) return evalCompareOrderExpr(literal.term, env);
  if (literal.kind === 'Expr' && isArithCall(literal.term)) return evalArithExpr(literal.term, env);
  if (literal.kind === 'Some') return [env];
  if (literal.kind === 'SomeIn') return evalSomeIn(literal, env);
  if (literal.kind === 'Every') return evalEvery(literal, env);
  if (literal.kind === 'And') return evalBody([...literal.left, ...literal.right], env);
  if (literal.kind === 'Or') {
    return (function* () {
      yield* evalBody(literal.left, env);
    })();
  }
  return evaluatorOf(literal.kind)(literal, env);
}

/** The envs under which every literal of `body` from the `from`-th on holds. */
export function* evalBody(body, env, from = 0) {
  if (from === body.length) {
    yield env;
    return;
  }
  for (const e of evalLiteral(body[from], env)) yield* evalBody(body, e, from + 1);
}

/** The first [value, env] pair of `term` under `env`, or undefined when the term is undefined. */
export function first(term, env) {
  const it = evaluate(term, env)[Symbol.iterator]();
  const step = it.next();
  if (step.done) return undefined;
  it.return?.();
  return step.value;
}
