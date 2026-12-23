// The fixpoint a declaration makes safe (L022-some): `some foo; foo == input.foos[foo]`
// binds foo by iterating the ref, then compares. OPA's safety stage expands each term of an
// expression into a support assignment and orders those by dependency, so a term whose
// variables a ref in another term binds is evaluated after that ref, whatever the source
// order. The evaluation core evaluates call arguments and collection items left to right,
// so a plain mention of such a variable first (`foo == …`, `[foo, input.foos[foo]]`) is
// undefined there. This stands in front of it only for that shape: a variable, unbound in
// the env, mentioned plainly in one term and in a ref's path in the same call or collection.
// Arguments and items are then evaluated in dependency order (a term that binds before a
// term that reads, source order otherwise), and the call itself is handed back to its own
// evaluator with the argument values bound to fresh variables, so builtin errors, output
// arguments and relations keep their own handling.

import { catalogueEntry } from '../../core/catalogue.js';
import { evaluate, intercept } from '../../core/eval.js';
import { nodeOf, specialOf } from '../../core/registry.js';
import { nodeAt } from '../../core/rule-tree.js';
import { arrayOf, holds, isArray, isObject, isSet, objectOf, setOf } from '../../core/value.js';

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const COLLECTIONS = new Set(['ArrayTerm', 'ObjectTerm', 'SetTerm']);
const SKIP = new Set(['kind', 'text', 'target', 'name', 'infix', 'negated', 'with', 'source']);

// The variables `term` mentions plainly and in a ref's path, into `plain` and `inRef`.
// A comprehension's variables are its own; a call's function name is no mention.
function collect(term, plain, inRef, inPath = false) {
  if (Array.isArray(term)) {
    for (const item of term) collect(item, plain, inRef, inPath);
    return;
  }
  if (term === null || typeof term !== 'object' || term.kind === 'Scalar') return;
  if (term.kind === 'Var') {
    if (!term.name.startsWith('_$')) (inPath ? inRef : plain).add(term.name);
    return;
  }
  if (COMPREHENSIONS.has(term.kind)) return;
  if (term.kind === 'Ref') {
    if (term.head.kind !== 'Var') collect(term.head, plain, inRef, inPath);
    else if (!inPath && term.head.name !== 'data' && term.head.name !== 'input') plain.add(term.head.name);
    for (const segment of term.path) collect(segment, plain, inRef, true);
    return;
  }
  if (term.kind === 'Call') {
    collect(term.args, plain, inRef, inPath);
    return;
  }
  for (const [field, value] of Object.entries(term)) {
    if (!SKIP.has(field)) collect(value, plain, inRef, inPath);
  }
}

function mentions(terms) {
  const plain = new Set();
  const inRef = new Set();
  collect(terms, plain, inRef);
  return { plain, inRef };
}

// Whether evaluating `terms` left to right could meet a variable before the ref that binds
// it: an unbound variable mentioned plainly and in a ref's path among them.
function needsReorder(terms, env) {
  const { plain, inRef } = mentions(terms);
  return [...plain].some((name) => inRef.has(name) && env.lookup(name) === undefined);
}

// The unbound variables `term` reads without a ref in it binding them: what blocks it.
function blocking(term, env) {
  const { plain, inRef } = mentions([term]);
  return [...plain].filter((name) => !inRef.has(name) && env.lookup(name) === undefined).length;
}

// The [values, env] pairs of `terms` evaluated in dependency order: at each step the term
// with the fewest blocking variables, source order breaking ties.
function* evalOrdered(terms, env, acc = [], done = []) {
  if (done.length === terms.length) {
    yield [acc, env];
    return;
  }
  let pick = -1;
  let fewest = Infinity;
  for (let i = 0; i < terms.length && fewest > 0; i++) {
    if (done.includes(i)) continue;
    const count = blocking(terms[i], env);
    if (count < fewest) {
      pick = i;
      fewest = count;
    }
  }
  for (const [value, e] of evalTerm(terms[pick], env)) {
    const values = [...acc];
    values[pick] = value;
    yield* evalOrdered(terms, e, values, [...done, pick]);
  }
}

// A collection term's [value, env] pairs, its items in dependency order.
function* evalCollection(term, env) {
  if (term.kind === 'ObjectTerm') {
    const entries = term.entries.map(([key, value]) => ({ kind: 'ArrayTerm', items: [key, value], text: '' }));
    for (const [pairs, e] of evalOrdered(entries, env)) yield [objectOf(pairs), e];
    return;
  }
  for (const [values, e] of evalOrdered(term.items, env)) {
    if (term.kind === 'SetTerm') {
      if (!values.some((v) => isArray(v) || isObject(v) || isSet(v))) yield [setOf(values), e];
    } else yield [arrayOf(values), e];
  }
}

function evalTerm(term, env) {
  if (COLLECTIONS.has(term.kind) && needsReorder([term], env)) return evalCollection(term, env);
  return evaluate(term, env);
}

let argCount = 0;

// A builtin call whose arguments are evaluated in dependency order, then handed to the
// call's own evaluator with each argument value bound to a fresh variable.
function* evalCall(call, env, next) {
  const name = call.target?.kind === 'builtin' ? call.target.name : null;
  const ruleSet = call.target?.kind === 'function'
    ? nodeAt(env.ctx.program.tree, call.target.path)?.rules : null;
  const arity = name !== null ? catalogueEntry(name)?.arity : ruleSet?.rules[0]?.args?.length;
  if (arity === undefined || (name !== null && specialOf(name) !== undefined)
    || (call.args.length !== arity && call.args.length !== arity + 1)) {
    yield* next();
    return;
  }
  const inputs = call.args.slice(0, arity);
  if (!needsReorder(inputs, env)) {
    yield* next();
    return;
  }
  const output = call.args.slice(arity);
  for (const [values, e] of evalOrdered(inputs, env)) {
    let bound = e;
    const args = values.map((value) => {
      const fresh = `$some-arg-${argCount}`;
      argCount += 1;
      bound = bound.bind(fresh, value);
      return { kind: 'Var', name: fresh, text: fresh };
    });
    yield* nodeOf('Call')({ ...call, args: [...args, ...output] }, bound);
  }
}

// A plain expression term, or a collection, of the same shape.
function* evalExpr(literal, env, next) {
  if (literal.term.kind === 'Call' || !needsReorder([literal.term], env)) {
    yield* next();
    return;
  }
  for (const [value, e] of evalTerm(literal.term, env)) if (holds(value)) yield e;
}

function* evalCollectionNode(term, env, next) {
  if (!needsReorder([term], env)) {
    yield* next();
    return;
  }
  yield* evalCollection(term, env);
}

/** Registers the dependency-order evaluation in front of the core's. */
export function interceptReorder() {
  intercept('node', 'Call', evalCall);
  intercept('literal', 'Expr', evalExpr);
  for (const kind of COLLECTIONS) intercept('node', kind, evalCollectionNode);
}
