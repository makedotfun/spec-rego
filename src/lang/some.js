// L022-some. Only the identifier list belongs to this leaf.
import { walk } from '../core/ast-walk.js';
import { afterStages } from '../core/compile.js';
import { bareNames } from '../core/iteration.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { defineNode, defineSyntax, ruleOf } from '../core/registry.js';
import { landedNode } from '../core/landed.js';
import { num } from '../core/number.js';
import { equal, isArray, isNumber, isObject, isSet } from '../core/value.js';
import { ROOT_DOCUMENTS, UNIFY } from '../core/syntax.js';

function parseSome(p, token) {
  const vars = [];
  do {
    if (p.peek().type !== 'ident') p.fail('expected variable');
    const name = p.next();
    vars.push({ kind: 'Var', name: name.value, text: name.text });
  } while (p.accept(','));
  // Preserve the core's variable-only membership grammar, even with
  // no L024 syntax entry. Membership evaluation stays with its owner.
  if (vars.length <= 2 && p.accept('in')) {
    const domain = p.parseTerm(0);
    const key = vars.length === 2 ? vars[0] : null;
    return { kind: 'SomeIn', key, value: vars.at(-1), domain, text: p.text(token), negated: false, with: [] };
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

// Scope resolution gives shadowing declarations distinct names. Retain any
// binding already produced for this local by a reordered goal.
function evalSome(_literal, env) {
  return [env];
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);
intercept('literal', 'Some', evalSome);

// The early core drops object pairs when a key is present. Keep the
// registered membership implementation in charge whenever available.
function entries(domain) {
  if (isObject(domain)) return domain.entries();
  if (isArray(domain)) return domain.map((v, i) => [num(i), v]);
  if (isSet(domain)) return domain.values().map((v) => [v, v]);
  return [];
}

function* keyedPairs(literal, env) {
  for (const [domain, e] of evaluate(literal.domain, env)) {
    for (const [key, value] of entries(domain)) {
      for (const keyed of match(literal.key, key, e)) yield* match(literal.value, value, keyed);
    }
  }
}

intercept('literal', 'SomeIn', (lit, env, next) =>
  lit.key && !landedNode('SomeIn') ? keyedPairs(lit, env) : next());

// For x == xs[f(x)] a solution must be an element of xs. Enumerate
// (key, candidate) and keep it precisely when f(candidate) equals key.
// Only plan arithmetic in one local and numeric constants. Never hide an
// additional unsafe variable or an unresolved function from the compiler.
function arithmetic(term, name) {
  if (term.kind === 'Var') return term.name === name;
  if (term.kind === 'Scalar') return isNumber(term.value);
  return term.kind === 'Call' && ['+', '-', '*', '/', '%'].includes(term.infix)
    && term.args.every((arg) => arithmetic(arg, name));
}

function keyTerm(term, variable) {
  if (term.kind === 'Var') return variable;
  if (term.kind === 'Scalar') return term;
  const args = term.args.map((arg) => keyTerm(arg, variable));
  return { ...term, args, target: { kind: 'builtin', name: term.fn.head.name } };
}

function planKey(call, left, ref) {
  const key = ref.path.at(-1);
  if (key?.kind !== 'Call' || !arithmetic(key, left.name) || !bareNames([key]).includes(left.name)) return;
  // The index is a finite generator for safety. Retain the computation
  // for evaluation under the final (possibly renamed) local.
  call.computedIndex = { expression: key };
  ref.path[ref.path.length - 1] = { ...left };
}

function* fixedPoints(call, env) {
  const [ref, variable] = call.args;
  const prefix = { ...ref, path: ref.path.slice(0, -1) };
  const expr = keyTerm(call.computedIndex.expression, variable);
  for (const [domain, outer] of evaluate(prefix, env)) {
    for (const [key, value] of entries(domain)) {
      if (!isNumber(value)) continue;
      for (const bound of match(variable, value, outer)) {
        for (const [index, e] of evaluate(expr, bound)) {
          if (equal(index, key)) yield [true, e];
        }
      }
    }
  }
}

intercept('node', 'Call', (call, env, next) => call.computedIndex ? fixedPoints(call, env) : next());

// Follow dependencies only through declared locals in this same body.
// An open chain is not a source of bindings for a bare comparison.
function closesCycle(edges, start, keys) {
  const todo = [...keys];
  const seen = new Set();
  while (todo.length) {
    const name = todo.pop();
    if (name === start) return true;
    if (seen.has(name)) continue;
    seen.add(name);
    for (const key of edges.get(name) ?? []) todo.push(key);
  }
  return false;
}

function planIndexes(body, locals) {
  const edges = new Map();
  const candidates = [];
  for (const lit of body) {
    if (lit.kind !== 'Expr' || lit.negated) continue;
    const call = lit.term;
    if (call.kind !== 'Call' || call.infix !== '==') continue;
    const [left, right] = call.args;
    if (left.kind !== 'Var' || !locals.has(left.name) || right.kind !== 'Ref') continue;
    planKey(call, left, right);
    const keys = right.path.filter((k) => k.kind === 'Var' && locals.has(k.name)).map((k) => k.name);
    if (!keys.length) continue;
    edges.set(left.name, [...(edges.get(left.name) ?? []), ...keys]);
    candidates.push({ call, name: left.name, keys });
  }
  for (const { call, name, keys } of candidates) {
    if (keys.includes(name)) {
      // Read the producing ref first, including in every's nested safety pass.
      call.args.reverse();
    } else if (closesCycle(edges, name, keys)) {
      // The ref supplies the index but not the left variable. Unify the
      // candidate value and let the remaining edges check consistency.
      call.infix = '=';
      call.fn = { kind: 'Ref', text: UNIFY, head: { kind: 'Var', name: UNIFY, text: UNIFY }, path: [] };
    }
  }
}

function declared(body) {
  return new Set(body.flatMap((lit) => lit.kind === 'Some' ? lit.vars.map((v) => v.name) : []));
}

// The parser spells bare input/data as refs. Under a declaration the
// compiler must see a Var instead, before type and recursion checks.
// Keep function names and the document targets of "with" intact.
function prepareBody(body, heads = []) {
  const locals = declared(body);
  if (!locals.size) return;
  planIndexes(body, locals);
  const names = new Set(ROOT_DOCUMENTS.filter((name) => locals.has(name)));
  if (!names.size) return;
  const skip = new WeakSet();
  walk([...body, ...heads], (node) => {
    if (skip.has(node)) return false;
    if (node.kind === 'Call') skip.add(node.fn);
    for (const mod of node.with ?? []) skip.add(mod.target);
    if (node.kind === 'Ref' && !node.path.length && names.has(node.head.name)) {
      node.kind = 'Var';
      node.name = node.head.name;
      delete node.head;
      delete node.path;
    }
    return true;
  });
}

// Chain the same pre-resolution entry used by the every leaf.
const complete = ruleOf('complete');
if (complete && typeof complete === 'object') {
  const prepare = complete.prepare;
  complete.prepare = (program) => {
    prepareBody(program.query);
    visitBodies(program, prepareBody);
    prepare?.(program);
  };
}

function visitBodies({ modules, query }, visit) {
  walk([...query, ...modules.flatMap((m) => m.rules)], (node) => {
    if (Array.isArray(node.body)) {
      const heads = node.kind === 'Every' ? [] :
        [node.term, node.key, node.value, ...(node.ref?.path ?? [])].filter(Boolean);
      visit(node.body, heads);
    }
    if (node.kind === 'And' || node.kind === 'Or') {
      visit(node.left);
      visit(node.right);
    }
  });
}

const binary = new Set(['equal', 'neq', 'lt', 'lte', 'gt', 'gte', 'plus', 'minus', 'mul', 'div', 'rem']);
const rightFirst = new WeakSet();

// A ref nested in an operand can produce the variable an earlier operand
// reads. A comprehension's own index cannot escape into the comparison.
function indexes(term, name) {
  let found = false;
  walk([term], (node) => {
    if (found || node.kind.endsWith('Compr')) return false;
    if (node.kind === 'Ref') found = node.path.some((key) => key.kind === 'Var' && key.name === name);
    return !found;
  });
  return found;
}

function orderBody(body) {
  const locals = declared(body);
  if (!locals.size) return;
  walk(body, (node) => {
    if (node.negated || node.body || node.kind === 'And' || node.kind === 'Or') return false;
    if (node.kind !== 'Call' || node.target?.kind !== 'builtin' ||
        !binary.has(node.target.name) || node.args.length !== 2) return true;
    const [read, producer] = node.args;
    const names = bareNames([read]).filter((name) => locals.has(name) && indexes(producer, name));
    if (names.length) rightFirst.add(node);
    return true;
  });
}

afterStages((program) => {
  orderBody(program.query);
  visitBodies(program, orderBody);
});

// Evaluate the producer once per solution. Reuse the original builtin in
// its written argument order, including for non-symmetric comparisons.
function* compareBound(call, env) {
  const [read, producer] = call.args;
  for (const [value, bound] of evaluate(producer, env)) {
    const constant = { kind: 'Scalar', text: producer.text, value };
    yield* evaluate({ ...call, args: [read, constant] }, bound);
  }
}

intercept('node', 'Call', (call, env, next) =>
  rightFirst.has(call) && bareNames([call.args[0]]).some((name) => !env.isBound(name)) ? compareBound(call, env) : next());
